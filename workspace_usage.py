"""Read Handy activity and keep dated Sotto usage without copying source text."""

from contextlib import closing
from datetime import date, datetime, timedelta
import os
from pathlib import Path
import sqlite3

from codex_usage import codex_usage


USAGE_FIELDS = ("inputTokens", "outputTokens", "totalTokens")
STATE_FILE = Path.home() / "Library/Application Support/Sotto/usage.sqlite3"


def token_counts(usage):
    if not isinstance(usage, dict):
        return None
    counts = tuple(usage.get(field) for field in USAGE_FIELDS)
    if all(type(count) is int and 0 <= count < 2**53 for count in counts) and counts[2]:
        return counts
    return None


def record_usage(source, usage):
    counts = token_counts(usage)
    if counts is None:
        return
    path = Path(os.environ.get("SOTTO_USAGE_STATE", STATE_FILE))
    try:
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        os.close(fd)
        with closing(sqlite3.connect(path, timeout=2)) as connection, connection:
            connection.execute("""CREATE TABLE IF NOT EXISTS usage (
                day TEXT NOT NULL, source TEXT NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL,
                total INTEGER NOT NULL, replies INTEGER NOT NULL, PRIMARY KEY (day, source)
            )""")
            today = date.today()
            connection.execute("""
                INSERT INTO usage VALUES (?, ?, ?, ?, ?, 1)
                ON CONFLICT(day, source) DO UPDATE SET
                    input=input+excluded.input, output=output+excluded.output,
                    total=total+excluded.total, replies=replies+1
            """, (today.isoformat(), source, *counts))
            connection.execute("DELETE FROM usage WHERE day < ?", ((today - timedelta(days=365)).isoformat(),))
    except (sqlite3.Error, OSError):
        # Usage recording should never block or replace the AI reply.
        pass


def handy_activity(path, days):
    if not path.is_file():
        return {"available": False}
    start = int(datetime.combine(days[0], datetime.min.time()).timestamp())
    try:
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as connection:
            rows = connection.execute("""
                SELECT date(timestamp, 'unixepoch', 'localtime'), count(*),
                       coalesce(sum(length(transcription_text)), 0), coalesce(sum(CASE WHEN saved THEN 1 ELSE 0 END), 0)
                FROM transcription_history WHERE timestamp >= ? AND timestamp <= ?
                GROUP BY 1
            """, (start, int(datetime.now().timestamp()))).fetchall()
    except (sqlite3.Error, OSError):
        return {"available": False}
    daily = {day: (count, characters, saved) for day, count, characters, saved in rows}
    return {"available": True, "days": [
        {"date": day.isoformat(), **dict(zip(("count", "characters", "saved"), daily.get(day.isoformat(), (0, 0, 0))))}
        for day in days
    ]}


def recent_usage(handy_dir):
    today = date.today()
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    first = days[0].isoformat()
    path = Path(os.environ.get("SOTTO_USAGE_STATE", STATE_FILE)).absolute()
    rows = []
    available = True
    tracking_since = None
    if path.is_file():
        try:
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as connection:
                tracking_since = connection.execute("SELECT min(day) FROM usage").fetchone()[0]
                rows = connection.execute("""
                    SELECT day, source, input, output, total, replies FROM usage
                    WHERE day >= ? AND day <= ? ORDER BY day
                """, (first, today.isoformat())).fetchall()
        except (sqlite3.Error, OSError):
            available = False
    daily = {day.isoformat(): {"date": day.isoformat(), **dict.fromkeys(USAGE_FIELDS, 0), "replies": 0}
             for day in days}
    sources = {}
    for day, source, *counts, replies in rows:
        values = {**dict(zip(USAGE_FIELDS, counts)), "replies": replies}
        by_source = sources.setdefault(source, dict.fromkeys(values, 0))
        for key, amount in values.items():
            daily[day][key] += amount
            by_source[key] += amount
    return {
        "handy": handy_activity((handy_dir / "history.db").absolute(), days),
        "tokens": {"available": available, "trackingSince": tracking_since, "days": list(daily.values()), "sources": sources},
        "codex": codex_usage.report_for(days),
    }
