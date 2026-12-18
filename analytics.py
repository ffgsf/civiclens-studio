"""Read-only cohort statistics over a reproducible, fictional city service log."""

import os
import sqlite3
from contextlib import closing
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path

TOPICS = {
    "noise": "夜间施工噪声",
    "trash": "垃圾堆积",
    "light": "路灯故障",
    "parking": "车辆违停",
    "water": "路面积水",
    "tree": "绿化养护",
}
STREETS = ["江湾街道", "云栖街道", "青禾街道", "星湖街道", "长风街道"]
AS_OF = date(2026, 12, 16)
_EXTRA_NOISE = (1, 1, 2, 2, 3, 4, 5)


def _samples():
    """Seed only intake and handling facts. The dashboard computes all totals."""
    topics = tuple(TOPICS)
    # Simulated days to resolution, with a tail for cases needing follow-up.
    delays = (0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 5, 7, 16)
    for age in reversed(range(90)):
        day = AS_OF - timedelta(days=age)
        seed = day.isoformat().encode("ascii")
        base = 30 + sha256(seed).digest()[0] % 15
        extra = _EXTRA_NOISE[-1 - age] if age < 7 else 0
        for i in range(base + extra):
            key = sha256(seed + b"/" + str(i).encode("ascii")).digest()
            street = STREETS[key[0] % len(STREETS)] if i < base else STREETS[0]
            topic = topics[key[1] % len(topics)] if i < base else "noise"
            due = day + timedelta(days=2 + key[2] % 2)
            delay = delays[key[3] % len(delays)]
            closed = day + timedelta(days=delay) if delay <= age else None
            yield (day.isoformat(), street, topic, due.isoformat(),
                   closed.isoformat() if closed else None)


def _database() -> Path:
    folder = Path(os.getenv("CIVIC_RUNTIME") or Path(__file__).parent / "runtime")
    # Keep a regular drive path while concurrent requests initialize the database.
    path = (folder / "civic_samples_v1.sqlite3").absolute()
    if path.exists():
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("PRAGMA user_version").fetchone()[0] == 1:
                return path
    path.parent.mkdir(parents=True, exist_ok=True)
    # Serialize concurrent first requests and publish rows and version atomically.
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("PRAGMA user_version").fetchone()[0] == 0:
            db.execute("""CREATE TABLE tickets (
                id INTEGER PRIMARY KEY,
                accepted_on TEXT NOT NULL,
                street TEXT NOT NULL,
                topic TEXT NOT NULL,
                due_on TEXT NOT NULL,
                closed_on TEXT
            )""")
            db.executemany(
                "INSERT INTO tickets(accepted_on, street, topic, due_on, closed_on) "
                "VALUES(?, ?, ?, ?, ?)", _samples()
            )
            db.execute("CREATE INDEX by_day ON tickets(accepted_on, street, topic)")
            db.execute("PRAGMA user_version = 1")
    return path


def stats(topic: str = "", street: str = "", days: int = 7) -> dict:
    """Compare two adjacent intake periods ending at AS_OF, both inclusive."""
    if not isinstance(topic, str) or (topic and topic not in TOPICS):
        raise ValueError("未知问题类别")
    if not isinstance(street, str) or (street and street not in STREETS):
        raise ValueError("未知街道")
    if type(days) is not int or not 1 <= days <= 30:
        raise ValueError("天数须为 1 至 30 的整数")

    first = AS_OF - timedelta(days=days - 1)
    before = first - timedelta(days=days)
    start, end = first.isoformat(), AS_OF.isoformat()
    # Only fixed SQL fragments are interpolated. All values use placeholders.
    filters = "accepted_on BETWEEN ? AND ?"
    values = [before.isoformat(), end]
    if street:
        filters += " AND street = ?"
        values.append(street)
    if topic:
        filters += " AND topic = ?"
        values.append(topic)
    sql = f"""WITH cohort AS (
  SELECT accepted_on >= ? AS current_period, closed_on, due_on
  FROM tickets WHERE {filters}
)
SELECT COUNT(*) FILTER (WHERE current_period) AS total,
       COUNT(*) FILTER (WHERE NOT current_period) AS previous,
       COUNT(closed_on) FILTER (WHERE current_period) AS closed,
       COUNT(*) FILTER (WHERE current_period AND closed_on IS NULL
                        AND due_on < ?) AS overdue
FROM cohort"""
    params = [start, *values, end]
    with closing(sqlite3.connect(_database().as_uri() + "?mode=ro", uri=True)) as db:
        size = db.execute("SELECT COUNT(*) FROM tickets").fetchone()[0]
        total, previous, closed, overdue = db.execute(sql, params).fetchone()
        daily = dict(db.execute(
            f"SELECT accepted_on, COUNT(*) FROM tickets WHERE {filters} GROUP BY accepted_on",
            values,
        ))
        # The breakdown shows all categories for a selected street for comparison.
        if street:
            labels = TOPICS
            counts = dict(db.execute(
                "SELECT topic, COUNT(*) FROM tickets WHERE accepted_on BETWEEN ? AND ? "
                "AND street = ? GROUP BY topic", (start, end, street)
            ))
        else:
            labels = {name: name for name in STREETS}
            counts = dict(db.execute(
                f"SELECT street, COUNT(*) FROM tickets WHERE {filters} GROUP BY street",
                [start, *values[1:]],
            ))
    trend = []
    for offset in range(days):
        day = (first + timedelta(days=offset)).isoformat()
        prior = (before + timedelta(days=offset)).isoformat()
        trend.append({"date": day, "count": daily.get(day, 0), "previous": daily.get(prior, 0)})
    ranking = [{"name": name, "count": counts.get(key, 0)} for key, name in labels.items()]
    ranking.sort(key=lambda row: -row["count"])
    return {
        "total": total, "previous": previous, "closed": closed, "overdue": overdue,
        "change": round(100 * (total - previous) / previous, 1) if previous else None,
        "rate": round(100 * closed / total, 1) if total else 0.0,
        "trend": trend, "ranking": ranking, "start": start, "end": end,
        "sql": sql, "params": params, "size": size,
    }
