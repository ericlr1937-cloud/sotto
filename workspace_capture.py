"""Local snapshots for explicitly captured text and pages."""

from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from queue import Queue
import sqlite3
from threading import Lock, Thread
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

from assistant_chat import is_text
from openai_responses import OpenAIError


STATE_FILE = Path.home() / "Library/Application Support/Sotto/captures.sqlite3"
MAX_CAPTURE_TEXT = 24_000
MAX_HISTORY = 40
MAX_PENDING = 6
PENDING = ("queued", "running")
BROWSER_ORIGIN = "chrome-extension://nedhfoiojgfakhdcbfpbdpkkkehnibeg"


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def field(data, key, limit):
    value = data.get(key, "")
    if not is_text(value):
        raise OpenAIError("capture_invalid_request", 400)
    return value.strip()[:limit]


def source_url(data):
    try:
        url = urlsplit(field(data, "url", 2048))
        if url.scheme not in ("http", "https") or not url.hostname or url.username is not None:
            return ""
        return urlunsplit((url.scheme, url.netloc, url.path, "", ""))
    except ValueError:
        return ""


class CaptureArchive:
    def __init__(self, analyze, state_file=None):
        self.analyze = analyze
        self.path = Path(state_file or os.environ.get("SOTTO_CAPTURE_STATE", STATE_FILE))
        self.lock = Lock()
        self.jobs = Queue()
        self.worker = None
        self.initialized = False

    def connect(self):
        if not self.initialized:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            fd = os.open(self.path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            os.close(fd)
        connection = sqlite3.connect(self.path, timeout=3)
        if not self.initialized:
            with connection:
                connection.execute("""CREATE TABLE IF NOT EXISTS captures (
                    id TEXT PRIMARY KEY, status TEXT NOT NULL, created TEXT NOT NULL, data TEXT NOT NULL
                )""")
                interrupted = connection.execute(
                    "SELECT data FROM captures WHERE status IN ('queued','running')"
                ).fetchall()
                for (entry,) in interrupted:
                    item = json.loads(entry)
                    item.update(status="error", error="capture_interrupted", completedAt=utc_now())
                    self.save(connection, item)
            self.initialized = True
        return connection

    @staticmethod
    def save(connection, item):
        connection.execute(
            "INSERT INTO captures VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status, data=excluded.data",
            (item["id"], item["status"], item["createdAt"], json.dumps(item, ensure_ascii=False)),
        )

    @staticmethod
    def read(connection, item_id):
        row = connection.execute("SELECT data FROM captures WHERE id=?", (item_id,)).fetchone()
        if row is None:
            raise OpenAIError("capture_not_found", 404)
        return json.loads(row[0])

    @staticmethod
    def recent(connection):
        return [json.loads(data) for (data,) in connection.execute(
            "SELECT data FROM captures WHERE status != 'draft' ORDER BY created DESC, rowid DESC LIMIT ?",
            (MAX_HISTORY,),
        )]

    def list(self, item_id=None, companion=False):
        with self.lock, closing(self.connect()) as connection:
            if item_id:
                return {"capture": self.read(connection, item_id)}
            if companion:
                return {"captures": [
                    {"id": capture_id, "source": "browser", "inOverlay": False}
                    for (capture_id,) in connection.execute("""
                        SELECT id FROM captures WHERE status='draft' AND json_extract(data,'$.source')='browser'
                        AND NOT coalesce(json_extract(data,'$.inOverlay'),0) ORDER BY created DESC LIMIT ?
                    """,(MAX_HISTORY,))
                ]}
            return {"captures": self.recent(connection)}

    def manage(self, data, browser=False):
        action = data.get("action")
        if browser and action in (None, "create"):
            action = "draft"
        with self.lock, closing(self.connect()) as connection, connection:
            item_id = field(data, "id", 50)
            if action in ("run", "delete", "get"):
                item = self.read(connection, item_id)
                if browser and item["source"] != "browser":
                    raise OpenAIError("capture_not_found", 404)
                if action == "get" and browser:
                    return {"capture": item}
                if browser and item["status"] != "draft" and not (
                    action == "run" and item["status"] == "error"
                ):
                    raise OpenAIError("capture_busy", 409)
                if item["status"] in PENDING:
                    raise OpenAIError("capture_busy", 409)
                if action == "delete":
                    connection.execute("DELETE FROM captures WHERE id=?", (item_id,))
                    if browser:
                        return {"deleted": True}
                    return {"captures": self.recent(connection)}
                if action != "run":
                    raise OpenAIError("capture_invalid_request", 400)
                if item["status"] == "draft" and "text" in data:
                    plain = data["text"]
                    if not is_text(plain) or not plain.strip():
                        raise OpenAIError("capture_text_required", 400)
                    plain = plain.strip()
                    item["text"] = plain[:MAX_CAPTURE_TEXT]
                    item["truncated"] = data.get("truncated") is True or len(plain) > MAX_CAPTURE_TEXT
            elif action in ("create", "draft"):
                kind = data.get("kind")
                if kind not in (("selection", "page") if browser else ("selection", "page", "prompt")):
                    raise OpenAIError("capture_invalid_request", 400)
                plain = data.get("text")
                if not is_text(plain) or not plain.strip():
                    raise OpenAIError("capture_text_required", 400)
                plain = plain.strip()
                source = "browser" if browser else "companion" if data.get("source") == "companion" else "web"
                item = {
                    "id": uuid4().hex, "kind": kind, "source": source, "title": field(data, "title", 200),
                    "text": plain[:MAX_CAPTURE_TEXT], "url": source_url(data),
                    "truncated": data.get("truncated") is True or len(plain) > MAX_CAPTURE_TEXT,
                    "language": "en" if data.get("language") == "en" else "zh", "createdAt": utc_now(),
                    "instruction": "", "inOverlay": browser and data.get("inOverlay") is True,
                }
            else:
                raise OpenAIError("capture_invalid_request", 400)
            if action == "draft":
                item.update(status="draft", summary="", error="", completedAt=None, model="", usage=None)
                self.save(connection, item)
                return {"capture": item}
            pending = connection.execute("SELECT count(*) FROM captures WHERE status IN ('queued','running')").fetchone()[0]
            if pending >= MAX_PENDING:
                raise OpenAIError("capture_busy", 429)
            if "instruction" in data:
                item["instruction"] = field(data, "instruction", 1200)
            if data.get("language") in ("en", "zh"):
                item["language"] = data["language"]
            # A browser capture always stays on a local model.
            model = "" if browser else field(data, "model", 250)
            consent = not browser and data.get("consent") is True
            item.update(status="queued", summary="", error="", completedAt=None, model="", usage=None)
            self.save(connection, item)
            connection.commit()
            if self.worker is None:
                self.worker = Thread(target=self.work, daemon=True, name="sotto-capture")
                self.worker.start()
            self.jobs.put((item, model, consent))
            return {"capture": item}

    def work(self):
        while True:
            item, model, consent = self.jobs.get()
            try:
                self.update(item, status="running")
                result = self.analyze(item, model, consent)
                self.update(item, status="done", summary=result["text"], model=result["model"],
                            usage=result.get("usage"), truncated=result["truncated"], completedAt=utc_now())
            except (OpenAIError, OSError, sqlite3.Error, ValueError, KeyError) as error:
                code = error.code if isinstance(error, OpenAIError) else "capture_unavailable"
                try:
                    self.update(item, status="error", error=code, completedAt=utc_now())
                except (OSError, sqlite3.Error):
                    pass
            finally:
                self.jobs.task_done()

    def update(self, item, **updates):
        item = {**item, **updates}
        with self.lock, closing(self.connect()) as connection, connection:
            self.save(connection, item)
