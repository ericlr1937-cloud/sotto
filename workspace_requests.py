"""Record limited local metadata about workbench AI requests."""

from contextlib import closing, contextmanager
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import sqlite3
from threading import Lock
from time import monotonic, time
from uuid import uuid4

from workspace_usage import token_counts, USAGE_FIELDS


STATE_FILE = Path.home() / "Library/Application Support/Sotto/requests.sqlite3"
RETENTION_SECONDS = 7 * 24 * 60 * 60
MAX_HISTORY = 500
REPORT_LIMIT = 100
OPERATIONS = {
    "assistant", "agent", "analysis", "rewrite", "capture", "schedule", "image",
    "transcription", "model_test", "model_discovery",
}
PROVIDERS = {
    "openai", "ollama", "bridge", "deepseek", "anthropic", "gemini", "claude-code",
    "codex", "gemini-cli", "hermes", "pi", "whisper", "handy", "local", "openai-compatible",
}
MODEL_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9.@_:/-]{0,159}")
TOKEN_PATTERN = re.compile(r"(?:^|[/:@])(?:sk-|AIza|ghp_|github_pat_|xox[baprs]-)", re.I)
_active = {}
_lock = Lock()
_schema = """CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY, started REAL NOT NULL, operation TEXT NOT NULL, provider TEXT, model TEXT,
    status TEXT NOT NULL, duration INTEGER NOT NULL, http_status INTEGER, reason TEXT,
    input INTEGER, output INTEGER, total INTEGER
)"""


def _model_id(value):
    if isinstance(value, str) and MODEL_ID.fullmatch(value) and not TOKEN_PATTERN.search(value):
        return value
    return None


def _provider(value, model):
    if isinstance(value, str):
        value = value.lower().replace("_", "-")
        value = {"claude": "claude-code", "openai-responses": "openai"}.get(value, value)
        if value in PROVIDERS:
            return value
    if model:
        prefix, separator, _ = model.partition("/")
        if prefix in PROVIDERS and separator:
            return prefix
        if model.startswith("claude-code:"):
            return "claude-code"
        if model.startswith("handy:"):
            return "handy"
        if model.startswith("whisper:"):
            return "whisper"
    return None


def _http_status(value):
    return value if type(value) is int and 100 <= value <= 599 else None


def _reason(code, status):
    code = code if isinstance(code, str) else ""
    if status in (408, 504) or "timeout" in code:
        return "timeout"
    if "quota" in code:
        return "quota"
    if status in (401, 403) or any(word in code for word in ("access_denied", "invalid_key", "auth_")):
        return "access"
    if status == 429 or "busy" in code:
        return "rate_limit"
    if status is not None and 400 <= status < 500:
        return "rejected"
    if status in (502, 503) or "unavailable" in code:
        return "unavailable"
    return "failed"


def _state():
    return Path(os.environ.get("SOTTO_REQUEST_STATE", STATE_FILE)).absolute()


def _store(row):
    path = _state()
    try:
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        descriptor = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        os.close(descriptor)
        with closing(sqlite3.connect(path, timeout=0.25)) as connection, connection:
            connection.execute(_schema)
            connection.execute("INSERT INTO requests VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", row)
            connection.execute("DELETE FROM requests WHERE started < ?", (time() - RETENTION_SECONDS,))
            connection.execute("""DELETE FROM requests WHERE id IN (
                SELECT id FROM requests ORDER BY started DESC, id DESC LIMIT -1 OFFSET ?
            )""", (MAX_HISTORY,))
    except (OSError, sqlite3.Error):
        # Monitoring must not change whether the original operation succeeds.
        pass


def _public_row(row):
    ident, started, operation, provider, model, status, duration, http_status, reason, *counts = row
    entry = {
        "id": ident, "startedAt": datetime.fromtimestamp(started, timezone.utc).isoformat(),
        "operation": operation, "status": status, "durationMs": duration,
    }
    for key, value in (("provider", provider), ("model", model), ("httpStatus", http_status), ("reason", reason)):
        if value is not None:
            entry[key] = value
    if counts[2] is not None:
        entry["usage"] = dict(zip(USAGE_FIELDS, counts))
    return entry


def recent_requests():
    path = _state()
    with _lock:
        running = [trace.row() for trace in _active.values()]
    stored = []
    if path.is_file() and not path.is_symlink():
        try:
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.25)) as connection:
                stored = connection.execute(
                    "SELECT * FROM requests WHERE started >= ? ORDER BY started DESC, id DESC LIMIT ?",
                    (time() - RETENTION_SECONDS, REPORT_LIMIT),
                ).fetchall()
        except (OSError, sqlite3.Error):
            return {"available": False, "requests": [_public_row(row) for row in running[:REPORT_LIMIT]]}
    rows = {row[0]: row for row in (*running, *stored)}
    latest = sorted(rows.values(), key=lambda row: (row[1], row[0]), reverse=True)[:REPORT_LIMIT]
    return {"available": True, "requests": [_public_row(row) for row in latest]}


class RequestTrace:
    def __init__(self, operation, model, provider):
        self.id = uuid4().hex
        self.started = time()
        self.clock = monotonic()
        self.operation = operation if operation in OPERATIONS else "assistant"
        self.model = _model_id(model)
        if self.operation == "agent" and provider == "gemini":
            provider = "gemini-cli"
        self.provider = _provider(provider, self.model)
        self.outcome = "running"
        self.http_status = None
        self.reason = None
        self.counts = (None, None, None)

    def identify(self, *, model=None, provider=None):
        model = _model_id(model)
        with _lock:
            self.model = model or self.model
            self.provider = _provider(provider, None) or self.provider or _provider(None, model)

    def complete(self, result=None, *, status=200):
        if isinstance(result, dict):
            self.identify(model=result.get("modelId") or result.get("model"))
        counts = token_counts(result.get("usage")) if isinstance(result, dict) else None
        with _lock:
            self.outcome = "ok"
            self.http_status = _http_status(status)
            if counts is not None:
                self.counts = counts

    def fail(self, code=None, *, status=None):
        status = _http_status(status)
        with _lock:
            self.outcome = "error"
            self.http_status = status
            self.reason = _reason(code, status)

    def cancel(self):
        with _lock:
            if self.outcome == "running":
                self.outcome = "cancelled"

    def row(self):
        return (self.id, self.started, self.operation, self.provider, self.model, self.outcome,
                round((monotonic() - self.clock) * 1000), self.http_status, self.reason, *self.counts)


@contextmanager
def trace_request(operation, *, model=None, provider=None):
    trace = RequestTrace(operation, model, provider)
    with _lock:
        _active[trace.id] = trace
    try:
        yield trace
    except (BrokenPipeError, ConnectionResetError, GeneratorExit):
        trace.cancel()
        raise
    except Exception as error:
        if trace.outcome == "running":
            trace.fail(getattr(error, "code", None), status=getattr(error, "status", None))
        raise
    else:
        if trace.outcome == "running":
            trace.complete()
    finally:
        with _lock:
            row = trace.row()
        _store(row)
        with _lock:
            _active.pop(trace.id, None)
