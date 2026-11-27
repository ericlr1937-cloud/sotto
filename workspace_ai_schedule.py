"""Run explicitly configured Sotto assistant tasks while the local server is open."""

from contextlib import contextmanager
from datetime import datetime, time, timedelta, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import stat
from tempfile import NamedTemporaryFile
from threading import Event, RLock, Thread
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


SCHEDULE_PATH = Path.home() / "Library" / "Application Support" / "Sotto" / "Scheduling" / "tasks.json"
MAX_TASKS = 24
MAX_HISTORY = 5
MAX_STORAGE_BYTES = 8 * 1024 * 1024
SAFE_ERROR = re.compile(r"(?:assistant|openai|bridge|ollama|schedule)_[a-z0-9_]{1,64}")
SAFE_ID = re.compile(r"[a-zA-Z0-9_-]{1,80}")
WALL_TIME = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")
USAGE_FIELDS = ("inputTokens", "outputTokens", "totalTokens")


def utc_now():
    return datetime.now(timezone.utc)


def timestamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def next_time(task, after):
    zone = ZoneInfo(task["timezone"])
    day = after.astimezone(zone).date()
    clock = time.fromisoformat(task["time"])
    interval = 1
    if task["frequency"] == "weekly":
        day += timedelta(days=(task["weekday"] - day.weekday()) % 7)
        interval = 7
    # Pick the first occurrence on a fall-back day. On a spring-forward day
    # the missing time shifts forward by the offset change.
    candidate = datetime.combine(day, clock, zone).astimezone(timezone.utc)
    if candidate <= after:
        day += timedelta(days=interval)
        candidate = datetime.combine(day, clock, zone).astimezone(timezone.utc)
    return timestamp(candidate)


def checked_text(value, field, limit, multiline=False):
    if isinstance(value, str):
        value = value.strip()
        if 0 < len(value) <= limit and all(
            char.isprintable() or (multiline and char in "\t\r\n") for char in value
        ):
            return value
    raise ValueError("schedule_invalid_" + field)


def checked_fields(data, current):
    name = checked_text(data.get("name"), "name", 80)
    prompt = checked_text(data.get("prompt"), "prompt", 12000, multiline=True)
    model = checked_text(data.get("model"), "model", 400)
    wall_time, frequency, zone = (data.get(field) for field in ("time", "frequency", "timezone"))
    if not isinstance(wall_time, str) or not WALL_TIME.fullmatch(wall_time):
        raise ValueError("schedule_invalid_time")
    if frequency not in ("daily", "weekly"):
        raise ValueError("schedule_invalid_frequency")
    if not isinstance(zone, str) or len(zone) > 100 or not re.fullmatch(r"[a-zA-Z0-9_+/-]+", zone):
        raise ValueError("schedule_invalid_timezone")
    try:
        ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("schedule_invalid_timezone") from None
    weekday = data.get("weekday") if frequency == "weekly" else None
    if frequency == "weekly" and (type(weekday) is not int or not 0 <= weekday <= 6):
        raise ValueError("schedule_invalid_weekday")
    assistant_id = data.get("assistant_id", "")
    if not isinstance(assistant_id, str) or (assistant_id and not SAFE_ID.fullmatch(assistant_id)):
        raise ValueError("schedule_invalid_assistant")
    language = data.get("language")
    if language not in ("zh", "en"):
        raise ValueError("schedule_invalid_language")
    consent = data.get("consent")
    if type(consent) is not bool:
        raise ValueError("schedule_invalid_consent")
    enabled = data.get("enabled", current["enabled"] if current else True)
    if type(enabled) is not bool:
        raise ValueError("schedule_invalid_enabled")
    return {
        "name": name, "prompt": prompt, "assistant_id": assistant_id, "model": model,
        "consent": consent, "language": language, "frequency": frequency, "time": wall_time,
        "timezone": zone, "weekday": weekday, "enabled": enabled,
    }


def check_private(file):
    info = os.fstat(file.fileno())
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or info.st_mode & 0o077 or info.st_size > MAX_STORAGE_BYTES):
        raise ValueError("schedule_storage_unavailable")


class TaskScheduler:
    def __init__(self, path=SCHEDULE_PATH):
        self.path = path
        self.lock = RLock()
        self.wake = Event()
        self.stopped = Event()
        self.worker = None

    @contextmanager
    def file_lock(self, name, blocking=True):
        directory = self.path.parent
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError("schedule_storage_unavailable")
        fd = os.open(directory / name, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        with os.fdopen(fd, "rb") as file:
            check_private(file)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
            except BlockingIOError:
                yield False
                return
            yield True

    @contextmanager
    def transaction(self):
        try:
            with self.lock, self.file_lock("tasks.lock"):
                yield self.read()
        except (OSError, RecursionError, json.JSONDecodeError, TypeError, KeyError):
            raise ValueError("schedule_storage_unavailable") from None

    def read(self):
        try:
            fd = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            return []
        with os.fdopen(fd, "rb") as file:
            check_private(file)
            tasks = json.load(file)
        if not isinstance(tasks, list) or len(tasks) > MAX_TASKS or any(
            not isinstance(task, dict) or not isinstance(task.get("id"), str)
            or task.get("status") not in ("idle", "queued", "running")
            or not isinstance(task.get("history"), list) or len(task["history"]) > MAX_HISTORY
            or type(task.get("enabled")) is not bool
            or task["enabled"] and not isinstance(task.get("next_run"), str)
            for task in tasks
        ):
            raise ValueError("schedule_storage_unavailable")
        return tasks

    def write(self, tasks):
        temporary = None
        try:
            with NamedTemporaryFile("w", encoding="utf-8", prefix="tasks-", dir=self.path.parent, delete=False) as file:
                temporary = Path(file.name)
                json.dump(tasks, file, ensure_ascii=False, separators=(",", ":"))
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary, self.path)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)

    @staticmethod
    def public(tasks):
        return [
            {key: value for key, value in task.items() if key != "started_at"}
            | {"last_run": next(iter(task["history"]), None)}
            for task in tasks
        ]

    def list(self):
        if not self.path.exists():
            return []
        with self.transaction() as tasks:
            return self.public(tasks)

    def manage(self, data):
        action = data.get("action")
        if action not in ("save", "run", "pause", "resume", "delete"):
            raise ValueError("schedule_invalid_action")
        details = data.get("task") if action == "save" else data
        if not isinstance(details, dict):
            raise ValueError("schedule_invalid_task")
        task_id = details.get("id")
        with self.transaction() as tasks:
            current = next((task for task in tasks if task["id"] == task_id), None)
            if current is None and (task_id is not None or action != "save"):
                raise ValueError("schedule_not_found")
            if action == "save":
                if current and current["status"] != "idle":
                    raise ValueError("schedule_busy")
                fields = checked_fields(details, current)
                if current is None:
                    if len(tasks) >= MAX_TASKS:
                        raise ValueError("schedule_limit")
                    current = {"id": uuid4().hex, "status": "idle", "history": []}
                    tasks.append(current)
                current.update(fields)
                current["next_run"] = next_time(current, utc_now()) if current["enabled"] else None
            elif action == "run":
                if current["status"] != "idle":
                    raise ValueError("schedule_busy")
                if self.worker is None or not self.worker.is_alive():
                    raise ValueError("schedule_unavailable")
                current["status"] = "queued"
            elif action == "delete":
                if current["status"] == "running":
                    raise ValueError("schedule_busy")
                tasks.remove(current)
            else:
                enabled = action == "resume"
                if current["enabled"] != enabled:
                    current["enabled"] = enabled
                    current["next_run"] = next_time(current, utc_now()) if enabled else None
            self.write(tasks)
            result = self.public(tasks)
        self.wake.set()
        return result

    @staticmethod
    def record(task, result, ended_at):
        entry = {"started_at": task.pop("started_at", ended_at), "finished_at": ended_at} | result
        task["history"] = [entry, *task["history"][:MAX_HISTORY - 1]]
        task["status"] = "idle"

    def claim(self):
        now = utc_now()
        started = timestamp(now)
        with self.transaction() as tasks:
            interrupted = [task for task in tasks if task["status"] == "running"]
            for task in interrupted:
                self.record(task, {
                    "status": "failed", "error": "schedule_interrupted", "text": "", "model": task["model"],
                }, started)
            due = [task for task in tasks if task["enabled"] and task["next_run"] <= started]
            queued = [task for task in tasks if task["status"] == "queued"]
            chosen = min(due, key=lambda task: task["next_run"]) if due else next(iter(queued), None)
            if chosen is not None:
                if chosen in due:
                    chosen["next_run"] = next_time(chosen, now)
                chosen.update(status="running", started_at=started)
            if interrupted or chosen is not None:
                self.write(tasks)
        return chosen

    def execute(self, task, run_task):
        try:
            output = run_task(task)
            text = output.get("text")
            if not isinstance(text, str) or not text.strip():
                result = {"status": "failed", "error": "assistant_empty_response", "text": "", "model": task["model"]}
            else:
                result = {
                    "status": "succeeded", "text": text[:8000].encode("utf-8", "replace").decode("utf-8"),
                    "model": task["model"],
                }
            usage = output.get("usage")
            if isinstance(usage, dict) and all(
                type(usage.get(field)) is int and 0 <= usage[field] < 2**53 for field in USAGE_FIELDS
            ):
                result["usage"] = {field: usage[field] for field in USAGE_FIELDS}
        except Exception as error:
            code = getattr(error, "code", None)
            if not isinstance(code, str) or not SAFE_ERROR.fullmatch(code):
                code = "schedule_run_failed"
            result = {"status": "failed", "error": code, "text": "", "model": task["model"]}
        with self.transaction() as tasks:
            stored = next(row for row in tasks if row["id"] == task["id"])
            self.record(stored, result, timestamp(utc_now()))
            self.write(tasks)

    def work(self, run_task):
        while not self.stopped.is_set():
            self.wake.clear()
            if self.stopped.is_set():
                return
            try:
                if self.path.exists():
                    # One runner across overlapping previews. A killed process
                    # releases this lock so its in-flight result can be recovered.
                    with self.file_lock("runner.lock", blocking=False) as locked:
                        task = self.claim() if locked else None
                        if task is not None:
                            self.execute(task, run_task)
                            continue
            except (OSError, ValueError):
                pass
            self.wake.wait(4)

    def start(self, run_task):
        with self.lock:
            if self.worker is None or not self.worker.is_alive():
                self.stopped.clear()
                self.worker = Thread(target=self.work, args=(run_task,), daemon=True, name="sotto-ai-schedule")
                self.worker.start()

    def stop(self):
        self.stopped.set()
        self.wake.set()
        if self.worker is not None:
            self.worker.join(timeout=1)


_scheduler = TaskScheduler()


def list_tasks():
    return _scheduler.list()


def manage_task(data):
    return _scheduler.manage(data)


def start_scheduler(run_task):
    _scheduler.start(run_task)


def stop_scheduler():
    _scheduler.stop()
