"""Offline integration tests. In-memory ASGI + MCP, fake HTTPS, private SQLite files."""

from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import deepseek_agent
from test_deepseek_agent import completion


RAIN = "暴雨后井盖旁边全是水，过马路得蹚过去"
GUIDE = RAIN + "，怎么处理？"


def _load(filename):
    spec = spec_from_file_location("_cloud_test_" + filename, Path(__file__).with_name(filename + ".py"))
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class CloudRoutingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory(prefix="civic-cloud-", dir=os.getenv("CIVIC_TEST_TMP"))
        cls.addClassCleanup(tmp.cleanup)
        cls.folder = (Path(tmp.name) / "独立运行目录").resolve()
        # Set only the three relevant variables. Never copy the real API configuration.
        for name, value in {"CIVIC_RUNTIME": str(cls.folder), "LANGSMITH_TRACING": "false",
                            "LANGCHAIN_TRACING_V2": "false"}.items():
            if name in os.environ:
                cls.addClassCleanup(os.environ.__setitem__, name, os.environ[name])
            else:
                cls.addClassCleanup(os.environ.pop, name, None)
            os.environ[name] = value
        env = {"CIVIC_RUNTIME": str(cls.folder), "DEEPSEEK_API_KEY": "mock-test-only"}
        cls.enterClassContext(patch.object(deepseek_agent, "os", SimpleNamespace(environ=env)))
        # Use a new compiled graph and checkpointer even if the real app is already imported.
        cls.flow = _load("workflow")
        cls.addClassCleanup(cls.flow._CHECKPOINTS.conn.close)
        if cls.flow.RUNTIME != cls.folder or cls.flow.DB.parent != cls.folder:
            raise RuntimeError("需要独立测试目录")
        previous = sys.modules.get("workflow")
        sys.modules["workflow"] = cls.flow
        try:
            cls.app = _load("app")
        finally:
            if previous is None:
                sys.modules.pop("workflow")
            else:
                sys.modules["workflow"] = previous
        cls.enterClassContext(patch.object(cls.flow, "model_ready", return_value=False))
        cls.enterClassContext(patch.object(cls.flow.kb, "_encoder", return_value=None))
        cls.client = cls.enterClassContext(TestClient(cls.app.app))

    def setUp(self):
        self.https = self.enterContext(patch.object(deepseek_agent.http.client, "HTTPSConnection"))
        self.reply = self.https.return_value.getresponse.return_value
        self.reply.status = 200
        self.respond("water", "guide")
        server = self.flow.tools_server
        self.tools = self.enterContext(patch.object(server, "call", wraps=server.call))

    def respond(self, topic, tool):
        self.reply.read.return_value = json.dumps(completion(topic, tool)).encode()

    def task(self, question, **changes):
        payload = {"question": question, "role": "operator", "llm": True, "policy": "deepseek", **changes}
        response = self.client.post("/api/run", json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["content-type"].startswith("text/event-stream"))
        self.assertNotIn("mock-test-only", response.text)
        events = []
        for block in response.text.strip().split("\n\n"):
            kind, data = block.split("\n")
            events.append((kind.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
        self.assertEqual(events[-1][0], "complete", events)
        result = events[-1][1]
        self.assertEqual([data for kind, data in events if kind == "step"], result["trace"])
        snapshot = self.client.get("/api/task/" + result["id"], params={"role": payload["role"]})
        self.assertEqual(snapshot.json(), result)
        return result

    def invoked(self):
        return [call.args[1] for call in self.tools.call_args_list]

    def orders_for(self, task):
        orders = self.client.get("/api/orders", params={"role": "operator"}).json()
        return [order for order in orders if order["run_id"] == task["id"]]

    def decide(self, task, accept, role="operator"):
        return self.client.post("/api/task/" + task["id"] + "/decision",
                                json={"role": role, "accept": accept})

    def test_info_and_query_schema(self):
        response = self.client.get("/api/info?role=operator")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("mock-test-only", response.text)
        self.assertNotIn(str(self.folder), response.text)
        cloud = response.json()["cloud"]
        self.assertTrue(cloud["configured"])
        self.assertEqual(cloud["budget_cny"], 0.5)
        for field, value in (("policy", "unknown"), ("role", "admin")):
            bad = {"question": GUIDE, "role": "operator", "llm": True, "policy": "deepseek", field: value}
            self.assertEqual(self.client.post("/api/run", json=bad).status_code, 422)
        self.https.assert_not_called()

    def test_local_fields_context_and_disabled_cloud_skip_provider(self):
        first = self.task("江湾街道近7天夜间施工噪声有多少件？")
        self.assertEqual(first["stats"]["total"], 28)
        self.assertEqual(self.task("那全市呢？", parent=first["id"])["stats"]["total"], 52)
        self.assertEqual(self.task(GUIDE, llm=False)["status"], "clarify")
        self.https.assert_not_called()

    def test_restricted_private_and_unsupported_queries_skip_provider(self):
        for query in ("暴雨后的内部督办规则是什么？", "暴雨投诉人姓名是什么？",
                      RAIN + "，请拨 188 0000 0000 处理", "上周暴雨投诉有多少？",
                      "小区电梯里的灯不亮，谁负责？"):
            with self.subTest(query=query):
                task = self.task(query)
                self.assertEqual(task["status"], "clarify")
                self.assertFalse(task.get("docs"))
                self.assertFalse(task.get("draft"))
        self.tools.assert_not_called()
        allowed = self.task("路面积水的内部督办规则是什么？", role="supervisor")
        self.assertIn("escalation", [doc["kind"] for doc in allowed["docs"]])
        self.assertEqual(self.client.get("/api/task/" + allowed["id"] + "?role=operator").status_code, 404)
        self.https.assert_not_called()

    def test_clarification_and_unavailable_model_do_not_trigger_tools(self):
        self.respond("", "clarify")
        task = self.task(GUIDE)
        self.assertEqual(task["status"], "clarify")
        self.assertIn("澄清", task["trace"][0]["detail"])
        self.reply.status = 402
        failed = self.task(GUIDE)
        self.assertEqual(failed["status"], "clarify")
        self.assertIn("余额不足", failed["trace"][0]["detail"])
        status = self.client.get("/api/info?role=operator").json()["cloud"]
        self.assertIn("余额不足", status["last_error"])
        self.assertEqual(self.https.call_count, 2)
        self.tools.assert_not_called()

    def test_read_guide_only(self):
        task = self.task(GUIDE)
        self.assertEqual(task["status"], "done")
        self.assertEqual(task["context"]["topic"], "water")
        self.assertFalse(task.get("stats"))
        self.assertIn("water-route", [doc["id"] for doc in task["docs"]])
        self.assertEqual(self.invoked(), ["search_guides"])
        self.assertIn("估算", task["trace"][0]["detail"])
        self.https.assert_called_once()

    def test_statistics_only_preserve_local_area_and_period(self):
        self.respond("water", "stats")
        task = self.task("青禾街道近14天" + RAIN + "，一共有多少件？")
        self.assertEqual(task["status"], "done")
        self.assertEqual(self.invoked(), ["query_tickets"])
        self.assertEqual(self.tools.call_args.kwargs, {"topic": "water", "street": "青禾街道", "days": 14})
        self.assertFalse(any(doc["kind"] == "route" for doc in task["docs"]))
        self.assertTrue(task["stats"])
        self.assertNotIn("青禾", self.https.return_value.request.call_args.args[2].decode())
        self.https.assert_called_once()

    def test_combined_read_cannot_create_or_approve(self):
        self.respond("water", "both")
        task = self.task("江湾街道近7天" + RAIN + "，有多少件，谁负责？不要派单。")
        self.assertEqual(self.invoked(), ["search_guides", "query_tickets"])
        self.assertEqual(task["status"], "done")
        self.assertFalse(task["context"]["create"])
        self.assertFalse(task.get("draft"))
        self.assertEqual(self.decide(task, True).status_code, 409)
        self.assertFalse(self.orders_for(task))
        self.https.assert_called_once()

    def test_model_cannot_inject_write_intent_or_change_permissions(self):
        for extra in ({"tool": "write_order"}, {"create": True}, {"role": "supervisor"}, {"accept": True}):
            body = completion("water", "guide")
            fn = body["choices"][0]["message"]["tool_calls"][0]["function"]
            fn["arguments"] = json.dumps({"topic": "water", "tool": "guide", **extra})
            self.reply.read.return_value = json.dumps(body).encode()
            task = self.task("江湾街道" + GUIDE)
            self.assertEqual(task["status"], "clarify")
            self.assertFalse(task["context"]["create"])
            self.assertEqual(task["role"], "operator")
            self.assertFalse(self.orders_for(task))
        self.assertEqual(self.https.call_count, 4)
        self.tools.assert_not_called()

    def test_workflow_rechecks_even_a_broken_planner(self):
        # Exercise the second validation layer independently of the HTTPS parser.
        for topic, tool in (("unknown", "guide"), ("water", "approve")):
            proposal = {"ok": True, "topic": topic, "tool": tool, "reason": "拒绝无效建议",
                        "role": "supervisor", "create": True, "accept": True}
            with patch.object(deepseek_agent, "plan", return_value=proposal) as planner:
                task = self.task(GUIDE)
                planner.assert_called_once_with(GUIDE)
            self.assertEqual(task["status"], "clarify")
            self.assertEqual(task["role"], "operator")
            self.assertFalse(task["context"]["create"])
            self.assertFalse(self.orders_for(task))
        self.https.assert_not_called()
        self.tools.assert_not_called()

    def test_human_confirmation_and_cancellation_never_replan(self):
        for accept in (True, False):
            task = self.task("江湾街道" + RAIN + "，请拟一张核查单。")
            self.assertEqual(task["status"], "pending")
            self.assertEqual(task["draft"]["reference"], "water-route")
            self.assertEqual(self.decide(task, "true").status_code, 422)
            self.assertEqual(self.decide(task, True, "supervisor").status_code, 409)
            self.assertFalse(self.orders_for(task))
            for _ in range(2):
                result = self.decide(task, accept).json()
                self.assertEqual(result["status"], "approved" if accept else "cancelled")
            self.assertEqual(len(self.orders_for(task)), int(accept))
        self.assertEqual(self.https.call_count, 2)
        self.assertEqual(self.invoked(), ["search_guides", "search_guides"])


if __name__ == "__main__":
    unittest.main()
