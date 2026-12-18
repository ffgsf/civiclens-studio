"""Regression checks against a disposable snapshot, never the running demo."""

import os
import sqlite3
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from analytics import STREETS, TOPICS, stats


class AnalyticsTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory(prefix="civic-data-", dir=os.getenv("CIVIC_TEST_TMP"))
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "模拟数据"
        runtime = patch.dict(os.environ, {"CIVIC_RUNTIME": str(self.path)})
        runtime.start()
        self.addCleanup(runtime.stop)

    def test_demo_case(self):
        result = stats("noise", "江湾街道", 7)
        expected = dict(size=3409, total=28, previous=11, change=154.5, closed=14,
                        overdue=1, rate=50.0, start="2026-12-10", end="2026-12-16")
        for name, value in expected.items():
            self.assertEqual(result[name], value, name)
        self.assertEqual([row["count"] for row in result["trend"]], [3, 3, 3, 3, 5, 5, 6])
        self.assertEqual([row["previous"] for row in result["trend"]], [1, 3, 2, 1, 2, 1, 1])

    def test_replay_summary_and_dates(self):
        result = stats("light", "星湖街道", 30)
        path = next(self.path.glob("*.sqlite3"))
        self.assertNotIn("星湖街道", result["sql"])
        self.assertNotIn("light", result["sql"])
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
            row = db.execute(result["sql"], result["params"]).fetchone()
            self.assertEqual(row, tuple(result[k] for k in ("total", "previous", "closed", "overdue")))
            span = db.execute("""
                SELECT MIN(accepted_on), MAX(accepted_on), COUNT(DISTINCT accepted_on)
                FROM tickets
            """).fetchone()
            self.assertEqual(span, ("2026-09-18", "2026-12-16", 90))
            invalid = db.execute("""
                SELECT COUNT(*) FROM tickets
                WHERE closed_on < accepted_on OR closed_on > '2026-12-16'
                      OR due_on < accepted_on
            """).fetchone()[0]
            self.assertEqual(invalid, 0)

    def test_consistent_breakdown_and_trend(self):
        for days in [1, 7, 14, 30]:
            for topic, street in [("", ""), ("noise", ""), ("", "云栖街道"), ("water", "云栖街道")]:
                with self.subTest(days=days, topic=topic, street=street):
                    data = stats(topic, street, days)
                    trend = data["trend"]
                    self.assertEqual(len(trend), days)
                    self.assertEqual(trend[0]["date"], data["start"])
                    self.assertEqual(trend[-1]["date"], data["end"])
                    self.assertEqual(sum(row["count"] for row in trend), data["total"])
                    self.assertEqual(sum(row["previous"] for row in trend), data["previous"])
                    self.assertLessEqual(data["overdue"] + data["closed"], data["total"])
                    ranking = data["ranking"]
                    counts = [r["count"] for r in ranking]
                    self.assertEqual(counts, sorted(counts, reverse=True))
                    self.assertEqual({r["name"] for r in ranking}, set(TOPICS.values() if street else STREETS))
                    if street and topic:
                        self.assertEqual(ranking, stats("", street, days)["ranking"])
                        self.assertIn({"name": TOPICS[topic], "count": data["total"]}, ranking)
                    else:
                        self.assertEqual(sum(counts), data["total"])

    def test_empty_windows(self):
        no_prior = stats("noise", "云栖街道", 1)
        self.assertEqual((no_prior["previous"], no_prior["change"]), (0, None))
        no_new = stats("noise", "青禾街道", 1)
        self.assertEqual((no_new["total"], no_new["rate"], no_new["change"]), (0, 0.0, -100.0))
        both_empty = stats("trash", "星湖街道", 1)
        self.assertEqual(both_empty["trend"], [{"date": "2026-12-16", "previous": 0, "count": 0}])
        self.assertIsNone(both_empty["change"])

    def test_reject_invalid_values_before_creating_database(self):
        for value in (0, -1, 31, 1.5, "7", True, None):
            with self.assertRaises(ValueError):
                stats(days=value)
        for key, value in (("street", "江湾"), ("topic", "未知"), ("topic", []), ("street", None)):
            with self.assertRaises(ValueError):
                stats(**{key: value})
        self.assertFalse(self.path.exists())

    def test_first_requests_share_one_snapshot(self):
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda _: stats(), range(12)))
        self.assertTrue(all(result == results[0] for result in results))
        self.assertEqual((results[0]["size"], results[0]["total"]), (3409, 270))
        self.assertEqual((results[0]["previous"], results[0]["closed"], results[0]["overdue"]),
                         (257, 176, 14))


if __name__ == "__main__":
    unittest.main()
