"""Local integration tests with private LangGraph checkpoints, sample data and orders."""
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory(prefix="civic-flow-", dir=os.getenv("CIVIC_TEST_TMP"))
        cls.addClassCleanup(tmp.cleanup)
        folder = Path(tmp.name).resolve() / "独立测试"
        env = patch.dict(os.environ, {"CIVIC_RUNTIME": str(folder)})
        env.start()
        cls.addClassCleanup(env.stop)
        # Load after setting the runtime, even if another test imported workflow already.
        spec = spec_from_file_location("_civic_test_flow", Path(__file__).with_name("workflow.py"))
        flow = module_from_spec(spec)
        sys.modules[spec.name] = flow
        cls.addClassCleanup(sys.modules.pop, spec.name, None)
        spec.loader.exec_module(flow)
        cls.addClassCleanup(flow._CHECKPOINTS.conn.close)
        if flow.RUNTIME != folder or flow.DB.parent != folder:
            raise RuntimeError("测试必须在独立的临时目录中运行")
        cls.flow = flow

    def orders_for(self, task):
        return [order for order in self.flow.listing(task["role"], orders=True)
                if order["run_id"] == task["id"]]

    def test_demo_retrieval_stats_and_streamed_trace(self):
        steps = []
        task = self.flow.run(self.flow.DEMO, emit=steps.append)
        self.assertEqual(task["status"], "pending")
        self.assertEqual(steps, task["trace"])
        self.assertGreaterEqual(len(steps), 4)
        self.assertTrue(all(event["ms"] >= 0 for event in steps))
        self.assertTrue(any("search_guides" in event["detail"] for event in steps))
        self.assertTrue(any("query_tickets" in event["detail"] for event in steps))
        self.assertEqual(task["stats"]["total"], 28)
        self.assertEqual(task["stats"]["previous"], 11)
        self.assertEqual(task["stats"]["change"], 154.5)
        self.assertEqual(task["draft"]["team"], "环境巡查组")
        self.assertEqual(task["draft"]["hours"], 2)
        self.assertEqual(task["draft"]["version"], "v2.0")
        self.assertIn("noise-route", [d["id"] for d in task["docs"]])
        self.assertEqual(self.orders_for(task), [])

    def test_follow_up_changes_scope_without_changing_topic(self):
        first = self.flow.run("江湾街道近7天夜间施工噪声有多少件？")
        second = self.flow.run("那全市呢？", parent=first["id"])
        self.assertEqual(second["status"], "done")
        self.assertEqual(second["context"]["topic"], "noise")
        self.assertEqual(second["context"]["street"], "")
        self.assertEqual(second["stats"]["total"], 52)
        self.assertEqual(second["stats"]["previous"], 46)
        self.assertEqual(self.flow.read_run(first["id"], first["role"])["stats"]["total"], 28)
        third = self.flow.run("改成近14天，哪个街道最多？", parent=second["id"])
        self.assertEqual(third["stats"]["total"], 98)
        self.assertIn("江湾", third["answer"])

    def test_missing_location_then_confirm(self):
        first = self.flow.run("路灯坏了，请帮我生成一张核查单。")
        self.assertEqual(first["status"], "clarify")
        self.assertTrue(first["context"]["pending"])
        self.assertFalse(first.get("draft"))
        second = self.flow.run("是云栖街道。", parent=first["id"])
        self.assertEqual(second["status"], "pending")
        self.assertEqual(second["draft"]["street"], "云栖街道")
        self.assertEqual(second["draft"]["team"], "照明维护组")
        self.assertFalse(self.orders_for(second))
        self.assertEqual(self.flow.decide(second["id"], "operator", True)["status"], "approved")
        self.assertEqual(len(self.orders_for(second)), 1)

    def test_concurrent_duplicate_approval_is_idempotent(self):
        task = self.flow.run("请给江湾街道垃圾堆积问题拟一张核查单。")
        self.assertEqual(task["status"], "pending")
        with ThreadPoolExecutor(max_workers=3) as pool:
            replies = list(pool.map(lambda _: self.flow.decide(task["id"], "operator", True), range(3)))
        self.assertTrue(all(r["status"] == "approved" for r in replies))
        self.assertEqual(len({r["order"]["code"] for r in replies}), 1)
        self.assertEqual(self.orders_for(task), [replies[0]["order"]])
        with self.assertRaises(ValueError):
            self.flow.decide(task["id"], "operator", False)

    def test_reject_and_repeat(self):
        task = self.flow.run("星湖街道路面积水，生成核查单。")
        for _ in range(2):
            self.assertEqual(self.flow.decide(task["id"], "operator", False)["status"], "cancelled")
        with self.assertRaises(ValueError):
            self.flow.decide(task["id"], "operator", True)
        self.assertFalse(self.orders_for(task))

    def test_new_graph_can_resume_from_disk_without_rerunning_tools(self):
        task = self.flow.run(self.flow.DEMO)
        self.assertEqual(task["status"], "pending")
        path = self.flow.RUNTIME / "checkpoints.db"
        self.assertTrue(path.is_file())
        with self.flow.SqliteSaver.from_conn_string(str(path)) as fresh:
            with patch.object(self.flow, "_CHECKPOINTS", fresh):
                graph = self.flow.build()
            with patch.object(self.flow, "GRAPH", graph), patch.object(self.flow.tools_server, "call") as call:
                final = self.flow.decide(task["id"], "operator", True)
                call.assert_not_called()
        self.assertEqual(final["status"], "approved")
        self.assertEqual(final["order"]["reference"], task["draft"]["reference"])
        self.assertEqual(self.orders_for(task), [final["order"]])

    def test_policy_rechecked_at_approval(self):
        task = self.flow.run("长风街道车辆违停，请拟核查单。")
        self.assertEqual(task["status"], "pending")
        with patch.object(self.flow.kb, "lookup", return_value={"version": "v9.0"}):
            result = self.flow.decide(task["id"], "operator", True)
        self.assertEqual(result["status"], "failed")
        self.assertFalse(self.orders_for(task))

    def test_single_simulated_timeout_then_success(self):
        task = self.flow.run(self.flow.DEMO, simulate=True)
        self.assertEqual(task["status"], "pending")
        self.assertEqual(task["stats"]["total"], 28)
        self.assertEqual(sum(e["state"] == "warn" for e in task["trace"]), 1)
        self.assertFalse(self.orders_for(task))

    def test_durable_stop_on_repeated_timeout(self):
        actual_call = self.flow.tools_server.call
        attempts = []

        def timeout(role, name, **args):
            if name == "query_tickets":
                attempts.append(args)
                raise TimeoutError("controlled test")
            return actual_call(role, name, **args)

        with patch.object(self.flow.tools_server, "call", side_effect=timeout):
            task = self.flow.run(self.flow.DEMO)
        self.assertEqual(len(attempts), 2)
        self.assertEqual(attempts[0], attempts[1])
        self.assertEqual(task["status"], "failed")
        self.assertFalse(task.get("draft"))
        self.assertFalse(self.orders_for(task))
        with self.assertRaises(ValueError):
            self.flow.decide(task["id"], "operator", True)

    def test_document_tool_failure_stops_dispatch(self):
        with patch.object(self.flow.tools_server, "call", side_effect=TimeoutError()):
            task = self.flow.run(self.flow.DEMO)
        self.assertEqual(task["status"], "failed")
        self.assertFalse(task.get("draft"))
        self.assertFalse(self.orders_for(task))

    def test_supervisor_scope_and_private_history(self):
        question = "夜间施工噪声的内部督办规则是什么？"
        restricted = self.flow.run(question, "operator")
        self.assertEqual(restricted["status"], "clarify")
        self.assertFalse(restricted.get("docs"))
        supervisor = self.flow.run(question, "supervisor")
        self.assertEqual(supervisor["status"], "done")
        self.assertIn("noise-escalation", [d["id"] for d in supervisor["docs"]])
        self.assertIsNone(self.flow.read_run(supervisor["id"], "operator"))
        self.assertNotIn(supervisor["id"], [r["id"] for r in self.flow.listing("operator")])
        with self.assertRaises(ValueError):
            self.flow.run("查看详情", "operator", parent=supervisor["id"])
        task = self.flow.run(self.flow.DEMO, "supervisor")
        with self.assertRaises(ValueError):
            self.flow.decide(task["id"], "operator", True)
        self.assertFalse(self.orders_for(task))

    def test_unknown_or_out_of_scope_never_writes(self):
        for q in ("地铁今天准点吗？", "江湾和青禾近7天积水怎么比？", "虹岸街道路灯坏了，生成核查单。",
                  "路灯故障与车辆违停近七天各有多少？", "查询近31天树木投诉数量", "去年积水多少件？",
                  "江湾街道楼上唱歌扰民，请帮忙生成工单。", "给我所有投诉人的手机号"):
            with self.subTest(question=q):
                task = self.flow.run(q)
                self.assertEqual(task["status"], "clarify")
                self.assertFalse(task.get("draft"))
                self.assertFalse(task.get("stats"))
                self.assertFalse(self.orders_for(task))

    def test_indoor_lighting_never_becomes_a_streetlight(self):
        import local_llm
        with patch.object(local_llm, "classify", side_effect=AssertionError("unexpected model call")):
            for q in ("小区电梯里一片漆黑，是哪组负责？","江湾街道楼梯间照明坏了，生成工单"):
                task = self.flow.run(q,llm=True)
                self.assertEqual(task["status"],"clarify")
                self.assertFalse(task.get("draft"))
            self.assertEqual(self.flow.run("江湾街道路灯坏了，多久反馈？",llm=True)["status"],"done")

    def test_facts_and_evidence_only(self):
        task = self.flow.run("街灯坏了，登记要补充什么材料？")
        self.assertEqual(task["status"], "done")
        self.assertIn("light-evidence", [d["id"] for d in task["docs"]])
        self.assertIn("灯杆", task["answer"])
        self.assertFalse(task.get("draft"))
        task = self.flow.run("统计办结率的分母怎么算？")
        self.assertIn("metric-status", [d["id"] for d in task["docs"]])
        self.assertIn("分母", task["answer"])
        self.assertFalse(task.get("draft"))

    def test_unknown_theme_does_not_expand_into_all_tickets(self):
        for q in ("江湾街道近期地铁准点率多少？", "帮我看看江湾街道最近7天有多少起楼道灯故障投诉？",
                  "全市近7天养狗投诉有多少件？"):
            with self.subTest(question=q):
                task = self.flow.run(q)
                self.assertEqual(task["status"], "clarify")
                self.assertFalse(task.get("stats"))
                self.assertFalse(task.get("draft"))
        self.assertEqual(self.flow.run("全市近一周有多少投诉？")["stats"]["total"], 270)

    def test_chinese_weeks_and_days(self):
        weeks = self.flow.run("近三周江湾街道积水有多少件？")
        days = self.flow.run("过去二十一天江湾街道积水有多少件？")
        self.assertEqual(weeks["context"]["days"], 21)
        self.assertEqual(days["context"]["days"], 21)
        self.assertEqual(weeks["stats"]["total"], 20)
        self.assertEqual(weeks["stats"], days["stats"])
        self.assertEqual(self.flow.run("近五周江湾街道积水有多少件？")["status"], "clarify")

    def test_ranking_and_closure_rate_are_in_the_answer(self):
        task = self.flow.run("近七天哪条街道垃圾堆积最多？")
        self.assertEqual(task["status"], "done")
        self.assertEqual(task["stats"]["ranking"][0], {"name": "青禾街道", "count": 11})
        self.assertIn("青禾街道", task["answer"])
        task = self.flow.run("江湾街道夜间施工噪声近七天办结率是多少？")
        self.assertRegex(task["answer"], r"办结率\s*50(\.0)?%")

    def test_historical_count_and_compound_query_are_not_dispatches(self):
        task = self.flow.run("我想知道青禾街道近七天开了多少工单？")
        self.assertEqual(task["status"], "done")
        self.assertEqual(task["stats"]["total"], 51)
        self.assertFalse(task.get("draft"))
        task = self.flow.run("近7天全市施工噪声派给谁，按什么口径计算环比？")
        self.assertEqual(task["status"], "done")
        self.assertIn("环境巡查组", task["answer"])
        self.assertIn("上期受理量", task["answer"])
        self.assertFalse(task.get("draft"))


if __name__ == "__main__":
    unittest.main()
