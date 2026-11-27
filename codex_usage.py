"""Read local Codex token events. No rollout contents are exported or copied to disk."""

from contextlib import closing, nullcontext
from dataclasses import dataclass, field
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sqlite3
from threading import Lock, Thread
from time import monotonic

try:
    from compression import zstd
except ImportError:
    zstd = None


TOKEN_FIELDS = ("input_tokens", "cached_input_tokens", "output_tokens", "total_tokens")
DAILY_FIELDS = ("inputTokens", "cachedInputTokens", "outputTokens", "totalTokens", "events")
ROLLOUT_ID = re.compile(r"([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.jsonl(?:\.zst)?$")
TOKEN_MARKER = b'"token_count"'
BLOCK_SIZE = 8 * 1024 * 1024
MAX_EVENT_BYTES = 16 * 1024
MAX_META_BYTES = 8 * 1024 * 1024
REFRESH_SECONDS = 30


def decode_object(line):
    try:
        value = json.loads(line)
    except (ValueError, UnicodeError):
        return {}
    return value if isinstance(value, dict) else {}


def timestamp(value):
    try:
        parsed = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo else None


def counts(usage):
    if not isinstance(usage, dict):
        return None
    values = tuple(usage.get(key, 0 if key == "cached_input_tokens" else None) for key in TOKEN_FIELDS)
    if not all(type(value) is int and 0 <= value < 2**53 for value in values):
        return None
    return values if values[1] <= values[0] else None


def token_records(handle, offset, stop):
    """Locate small usage records without allocating arbitrary-length transcript lines."""
    carry = b""
    pos = offset
    while stop is None or pos < stop:
        block = handle.read(BLOCK_SIZE if stop is None else min(BLOCK_SIZE, stop - pos))
        if not block:
            break
        data = carry + block
        start = pos - len(carry)
        pos += len(block)
        limit = data.rfind(b"\n") + 1
        if limit:
            hit = data.find(TOKEN_MARKER, 0, limit)
            while hit >= 0:
                newline = data.rfind(b"\n", max(0, hit - 512), hit)
                line_start = newline + 1
                if newline >= 0 or hit < 512:
                    line_end = data.find(b"\n", hit, min(limit, line_start + MAX_EVENT_BYTES))
                    if line_end >= 0 and b'"event_msg"' in data[line_start:hit]:
                        yield data[line_start:line_end], start + limit
                        hit = line_end
                hit = data.find(TOKEN_MARKER, hit + len(TOKEN_MARKER), limit)
            yield None, start + limit
        carry = data[limit:][-MAX_EVENT_BYTES:]


@dataclass
class FileUsage:
    metadata: tuple
    offset: int = 0
    last_total: tuple | None = None
    fork_time: datetime | None = None
    fork_parent: str | None = None
    events: list = field(default_factory=list)
    partial: bool = False

    def ingest(self, line, first, last):
        record = decode_object(line)
        payload = record.get("payload")
        if record.get("type") != "event_msg" or not isinstance(payload, dict) or payload.get("type") != "token_count":
            return
        info = payload.get("info")
        if not isinstance(info, dict):
            return
        total = counts(info.get("total_token_usage"))
        latest = counts(info.get("last_token_usage"))
        previous = self.last_total
        if total is not None:
            self.last_total = total
            if total == previous:
                return
        seen_at = timestamp(record.get("timestamp"))
        if seen_at is None or (self.fork_time is not None and seen_at < self.fork_time):
            return
        local_day = seen_at.astimezone().date()
        if not first <= local_day <= last:
            return
        if previous is not None and total is not None:
            change = tuple(current - before for current, before in zip(total, previous))
            if all(value >= 0 for value in change) and change[3]:
                latest = latest if latest and 0 < latest[3] <= change[3] else change
        if latest and latest[3]:
            self.events.append((local_day, seen_at, total, latest))
        elif total and total[3]:
            # A cumulative-only record with no baseline cannot be assigned to one day.
            self.partial = True


def scan_file(path, stat, saved, offset, first, last):
    signature = (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns)
    compressed = path.suffix == ".zst"
    if saved and signature == saved.metadata:
        return saved
    growing = (not compressed and saved and signature[:2] == saved.metadata[:2]
               and stat.st_size > saved.metadata[2])
    state = saved if growing else FileUsage(signature)
    if compressed and zstd is None:
        raise OSError("Codex compressed rollouts require Zstandard support")
    with path.open("rb") as raw, (zstd.ZstdFile(raw) if compressed else nullcontext(raw)) as handle:
        if not growing:
            meta = decode_object(handle.readline(MAX_META_BYTES)).get("payload")
            if isinstance(meta, dict) and isinstance(meta.get("forked_from_id"), str):
                state.fork_parent = meta["forked_from_id"]
                state.fork_time = timestamp(meta.get("timestamp"))
            state.offset = 0 if compressed else offset
        handle.seek(state.offset)
        for line, reached in token_records(handle, state.offset, None if compressed else stat.st_size):
            if line is None:
                state.offset = reached
            else:
                state.ingest(line, first, last)
    state.metadata = signature
    return state


def rollout_offsets(home, first):
    """Use the local turn index only to skip old bytes, never as a token source."""
    database = home / "thread_history_1.sqlite"
    if not database.is_file():
        return {}
    try:
        cutoff = int(datetime.combine(first, datetime.min.time()).timestamp())
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
            return dict(db.execute("""
                SELECT thread_id, max(rollout_byte_offset)
                FROM thread_turns
                WHERE started_at < ? AND rollout_byte_offset > 0
                GROUP BY thread_id
            """, (cutoff,)))
    except (OSError, sqlite3.Error):
        return {}


def recent_rollouts(home, first):
    cutoff = datetime.combine(first, datetime.min.time()).timestamp()
    candidates = {}
    partial = False
    for folder in ("sessions", "archived_sessions"):
        for path in (home / folder).rglob("rollout-*.jsonl*"):
            match = ROLLOUT_ID.search(path.name)
            if not match:
                continue
            try:
                stat = path.stat()
            except OSError:
                partial = True
                continue
            if stat.st_mtime < cutoff:
                continue
            session = match[1]
            prior = candidates.get(session)
            if prior is None or stat.st_mtime_ns > prior[1].st_mtime_ns:
                candidates[session] = path, stat
    return candidates, partial


def timeline_root(session, cache):
    lineage = set()
    while session in cache and cache[session].fork_parent:
        if session in lineage:
            return min(lineage)
        lineage.add(session)
        session = cache[session].fork_parent
    return session


def collect(home, days, previous):
    if not any((home / folder).is_dir() for folder in ("sessions", "archived_sessions")):
        return {"available": False}, {}
    first, last = days[0], days[-1]
    candidates, partial = recent_rollouts(home, first)
    offsets = rollout_offsets(home, first)
    daily = {day: dict.fromkeys(DAILY_FIELDS, 0) for day in days}
    cache = {}
    for session, (path, stat) in candidates.items():
        offset = offsets.get(session, 0)
        try:
            current = scan_file(path, stat, previous.get(session), offset if offset < stat.st_size else 0, first, last)
        except (EOFError, OSError, ValueError):
            partial = True
            continue
        cache[session] = current
        partial |= current.partial
    seen_events = set()
    for session, current in cache.items():
        root = timeline_root(session, cache)
        for day, seen_at, cumulative, event in current.events:
            identity = (root, seen_at, cumulative, event)
            if identity in seen_events:
                continue
            seen_events.add(identity)
            for key, value in zip(DAILY_FIELDS, (*event, 1)):
                daily[day][key] += value
    return {"available": True, "partial": partial, "days": [
        {"date": day.isoformat(), **values} for day, values in daily.items()
    ]}, cache


class CodexUsage:
    def __init__(self):
        self.lock = Lock()
        self.key = None
        self.report = None
        self.cache = {}
        self.refreshing = False
        self.updated = 0.0

    def report_for(self, days):
        home = Path(os.environ.get("SOTTO_CODEX_DATA") or os.environ.get("CODEX_HOME") or Path.home() / ".codex").absolute()
        with self.lock:
            key = home, tuple(days)
            if self.key != key and not self.refreshing:
                self.key, self.report, self.cache = key, None, {}
            if self.key != key:
                return {"available": True, "loading": True}
            if not self.refreshing and (self.report is None or monotonic() - self.updated >= REFRESH_SECONDS):
                self.refreshing = True
                Thread(target=self.refresh, args=(home, days), daemon=True, name="sotto-codex-usage").start()
            if self.report is None:
                return {"available": True, "loading": True}
            return {**self.report, "loading": self.refreshing}

    def refresh(self, home, days):
        report, cache = {"available": False}, {}
        try:
            report, cache = collect(home, days, self.cache)
        finally:
            with self.lock:
                self.report, self.cache = report, cache
                self.updated = monotonic()
                self.refreshing = False


codex_usage = CodexUsage()
