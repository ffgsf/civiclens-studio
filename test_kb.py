"""Knowledge tests. Run python -m unittest test_kb -v in the project directory."""
from __future__ import annotations
import unittest
from unittest.mock import patch

import kb


class KnowledgeTests(unittest.TestCase):
    def test_current_version_replaces_legacy_book(self):
        old = {d["id"]: d for d in kb._catalog("operator", "2026-10-31")}
        new = {d["id"]: d for d in kb._catalog("operator", "2026-11-01")}
        self.assertEqual(old["noise-route"]["version"], "v1.0")
        self.assertIn("12 个自然小时", old["noise-route"]["text"])
        self.assertEqual(new["noise-route"]["version"], "v2.0")
        self.assertIn("2 个自然小时", new["noise-route"]["text"])
        self.assertNotIn("综合服务组", str(kb.catalog("supervisor")))

    def test_acl_before_document_access(self):
        seen = []
        loader = kb.Path.read_text

        def spy(path, *args, **kwargs):
            seen.append(path.name)
            return loader(path, *args, **kwargs)

        with patch.object(kb.Path, "read_text", spy):
            docs = kb.catalog("operator")
            self.assertTrue(docs)
            self.assertTrue(all(d["scope"] == "operator" for d in docs))
            self.assertIsNone(kb.lookup("noise-escalation", "operator"))
            self.assertFalse(kb.search("路灯内部督办", "operator"))
        self.assertNotIn("review.md", seen)
        self.assertNotIn("dispatch-v1.md", seen)
        self.assertEqual(kb.catalog("unknown"), [])
        self.assertFalse(kb.search("路灯", "unknown"))

    def test_ids_are_unique_and_role_caches_do_not_mix(self):
        for role in ("supervisor", "operator", "supervisor"):
            docs = kb.catalog(role)
            self.assertEqual(len(docs), len({d["id"] for d in docs}))
            self.assertEqual(len(docs), 16 if role == "operator" else 22)
            for doc in docs:
                self.assertEqual(kb.lookup(doc["id"], role), doc)
                self.assertLessEqual(doc["date"], kb.SNAPSHOT)
        self.assertEqual(kb.search("内部督办", "supervisor", "noise")[0]["id"], "noise-escalation")
        self.assertEqual(kb.search("内部督办", "operator", "noise"), [])

    def test_retrieval_and_routing_agree(self):
        self.assertEqual(set(kb.ROUTES), {"noise", "trash", "light", "water", "parking", "tree"})
        for key, route in kb.ROUTES.items():
            hit = kb.search("转给谁？多久反馈？", "operator", key)[0]
            self.assertEqual(hit["id"], key + "-route")
            self.assertIn(route["team"], hit["text"])
            self.assertIn(f"{route['hours']} 个自然小时", hit["text"])
            self.assertLessEqual(hit["score"], 1.0)
            self.assertEqual(kb.search("要提供哪些材料", "operator", key)[0]["id"], key + "-evidence")
            self.assertEqual(kb.search("内部复核", "supervisor", key)[0]["id"], key + "-escalation")

    def test_no_forced_hit(self):
        for q in ("", "  ", "地铁几点收班？", "天气预报", "在哪办理个人社保"):
            self.assertEqual(kb.search(q, "operator"), [])
        self.assertEqual(kb.search("路灯故障", "operator", "noise"), [])
        self.assertEqual(kb.search("垃圾堆积", "operator", limit=0), [])

    def test_local_no_model_mode(self):
        with patch.object(kb, "_encoder", return_value=None):
            self.assertNotIn("BGE", kb.engine_name())
            rows = kb.search("路灯故障怎么处理", "operator")
            self.assertEqual(rows[0]["id"], "light-route")
            self.assertIsNone(rows[0]["cosine"])
            self.assertEqual(kb.search("环比怎么算", "operator")[0]["id"], "metric-growth")
            self.assertTrue(kb.evaluate()["total"] >= 22)

    def test_recompute_metrics_and_label_scope(self):
        report = kb.evaluate()
        self.assertGreaterEqual(report["total"], 22)
        self.assertEqual(len(report["cases"]), report["total"])
        for name in ("baseline", "enhanced"):
            hits = 0
            rr = 0
            for row in report["cases"]:
                ids = row[name + "_ids"]
                self.assertLessEqual(len(ids), 3)
                self.assertIsNotNone(kb.lookup(row["expected"], row["role"]))
                self.assertTrue(all(kb.lookup(i, row["role"]) for i in ids))
                if row["expected"] in ids:
                    hits += 1
                    rank = ids.index(row["expected"]) + 1
                    rr += 1 / rank
                    self.assertEqual(row[name + "_rank"], rank)
                else:
                    self.assertEqual(row[name + "_rank"], 0)
            self.assertEqual(round(rr / report["total"], 5), report[name]["mrr"])
            self.assertEqual(round(hits / report["total"], 5), report[name]["hit3"])


if __name__ == "__main__":
    unittest.main()
