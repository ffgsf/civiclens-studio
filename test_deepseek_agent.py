"""Offline contract tests. All credentials, network responses and ledgers are fake."""

import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import deepseek_agent as agent


QUESTION = "江湾街道近7天夜间施工噪声投诉比上期多了多少？该转给谁，多久反馈？请拟一张核查单。"


def completion(topic="noise", tool="both"):
    call = {
        "type": "function", "id": "call_123",
        "function": {"name": "select_read_plan", "arguments": json.dumps(dict(topic=topic, tool=tool))},
    }
    return {
        "model": "deepseek-flash",
        "choices": [{"finish_reason": "tool_calls", "message": {"role": "assistant", "tool_calls": [call]}}],
        "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120,
                  "prompt_cache_hit_tokens": 65, "prompt_cache_miss_tokens": 35},
    }


class AgentTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.env = {"CIVIC_RUNTIME": tmp.name, "DEEPSEEK_API_KEY": "test-only-no-real-secret"}
        # Do not copy or modify the process environment, even if a real key exists.
        self.enterContext(patch.object(agent, "os", SimpleNamespace(environ=self.env)))
        self.connect = self.enterContext(patch.object(agent.http.client, "HTTPSConnection"))
        self.conn = self.connect.return_value
        self.response = self.conn.getresponse.return_value
        self.respond(completion())

    def respond(self, content, code=200):
        self.response.status = code
        self.response.read.return_value = json.dumps(content).encode()

    def assertFallback(self, result):
        self.assertFalse(result["ok"])
        self.assertEqual((result["topic"], result["tool"]), ("", "clarify"))
        self.assertTrue(result["reason"])

    def test_configuration_and_status_never_send(self):
        self.env["DEEPSEEK_API_KEY"] = ""
        self.assertFalse(agent.status()["configured"])
        self.assertFallback(agent.plan(QUESTION))
        self.env["DEEPSEEK_KEY_FILE"] = str(self.folder / "missing")
        self.assertFalse(agent.status()["configured"])
        self.assertFallback(agent.plan(QUESTION))
        self.assertEqual(list(self.folder.iterdir()), [])
        self.connect.assert_not_called()

    def test_file_config_read_only_when_needed(self):
        self.env.pop("DEEPSEEK_API_KEY")
        secret = self.folder / "mock-key"
        self.env["DEEPSEEK_KEY_FILE"] = str(secret)
        secret.write_text("dummy-value\n", encoding="ascii")
        with patch.object(Path, "open", side_effect=AssertionError("unexpected file read")):
            self.assertTrue(agent.status()["configured"])
            self.assertFallback(agent.plan("没有线索"))
        self.assertTrue(agent.plan(QUESTION)["ok"])
        self.assertEqual(self.conn.request.call_args.args[3]["Authorization"], "Bearer dummy-value")
        self.assertNotIn("dummy", str(agent.status()))
        secret.write_text("bad\nvalue", encoding="ascii")
        self.assertFallback(agent.plan(QUESTION))
        self.connect.assert_called_once()

    def test_personal_information_overlong_or_unrelated_question_skips_provider(self):
        for q in (None, "", "路灯" * 260, "如何领养猫？", "近 7 天如何统计？", "噪声投诉人姓名",
                  "路灯电话", "路灯 188 1234 5678", "噪声 recipient@example.org", "车牌号与违停",
                  "路灯 https://example.org/", " ".join(agent.SCENE)):
            self.assertFallback(agent.plan(q))
        self.connect.assert_not_called()
        self.assertEqual(agent.status()["calls"], 0)

    def test_body_has_only_fixed_vocabulary_and_one_read_function(self):
        result = agent.plan(QUESTION + " 赵小树住在星湖街道，看过机密材料 A1234")
        self.assertTrue(result["ok"])
        self.assertEqual((result["topic"], result["tool"]), ("noise", "both"))
        self.connect.assert_called_once_with("api.deepseek.com", timeout=5)
        self.conn.request.assert_called_once()
        method, url, body, headers = self.conn.request.call_args.args
        self.assertEqual((method, url), ("POST", "/chat/completions"))
        self.assertTrue(headers["Authorization"].startswith("Bearer "))
        self.assertLessEqual(len(body), 3072)
        packet = json.loads(body)
        self.assertEqual(packet["model"], "deepseek-flash")
        self.assertEqual(packet["thinking"]["type"], "disabled")
        self.assertFalse(packet["stream"])
        self.assertEqual(packet["max_tokens"], 96)
        self.assertEqual(len(packet["tools"]), 1)
        self.assertEqual(packet["tool_choice"]["function"]["name"], "select_read_plan")
        self.assertEqual(len(packet["messages"]), 2)
        cues = set(packet["messages"][1]["content"].split())
        self.assertTrue(cues <= set(agent.SCENE + agent.CONTEXT))
        self.assertTrue({"施工", "噪声", "上期", "多久"} <= cues)
        persisted = (self.folder / "deepseek.sqlite3").read_bytes()
        for word in ("江湾", "星湖", "赵小树", "机密", "A1234", self.env["DEEPSEEK_API_KEY"]):
            self.assertNotIn(word.encode(), body + persisted)
            self.assertNotIn(word, str(result) + str(agent.status()))
        self.assertEqual(result["usage"]["cost_cny"], 0.0002326)
        self.assertEqual(agent.status()["spent_cny"], 0.0002326)

    def test_read_intents_and_clarification(self):
        for q, topic, tool in [
            ("暴雨后井盖旁边全是水，过马路得蹚过去，怎么处理？", "water", "guide"),
            ("人行道上放了一堆烂菜和塑料袋，好几天没人收，怎么处理？", "trash", "guide"),
            ("路灯故障有多少件", "light", "stats"),
            ("车横在人行道上，找谁？", "parking", "guide"),
            ("灌木长到人行道上了，哪个小组管？", "tree", "guide"),
        ]:
            self.respond(completion(topic, tool))
            result = agent.plan(q)
            self.assertEqual((result["topic"], result["tool"]), (topic, tool))
        self.respond(completion("", "clarify"))
        self.assertFallback(agent.plan(QUESTION))

    def test_malformed_or_untrusted_outputs_never_reach_downstream(self):
        for args in (
            '{"topic":"trash","tool":"delete"}',
            '{"topic":"noise","tool":"stats","role":"supervisor"}',
            '{"topic":"water","topic":"light","tool":"stats"}',
            '{"topic":[],"tool":"guide"}',
            '{"topic":"noise","tool":"clarify"}',
            '{"topic":"new_issue","tool":"guide"}',
            '{"topic":"","tool":"stats"}', "broken", None,
        ):
            data = completion()
            data["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"] = args
            self.respond(data)
            self.assertFallback(agent.plan(QUESTION))
        for variant in ("wrong_name", "too_many", "no_choice", "wrong_model", "truncated"):
            data = completion()
            calls = data["choices"][0]["message"]["tool_calls"]
            if variant == "wrong_name":
                calls[0]["function"]["name"] = "write_ticket"
            if variant == "too_many":
                calls.append(calls[0])
            if variant == "no_choice":
                data["choices"] = []
            if variant == "wrong_model":
                data["model"] = "other"
            if variant == "truncated":
                data["choices"][0]["finish_reason"] = "length"
            self.respond(data)
            self.assertFallback(agent.plan(QUESTION))

    def test_missing_usage_keeps_reserve_then_blocks(self):
        self.env["DEEPSEEK_BUDGET_CNY"] = "0.01"
        data = completion()
        data.pop("usage")
        self.respond(data)
        result = agent.plan(QUESTION)
        self.assertFallback(result)
        self.assertTrue(result["usage"]["reserved"])
        self.assertEqual(agent.status()["remaining_cny"], 0)
        self.assertIn("预算", agent.plan(QUESTION)["reason"])
        self.connect.assert_called_once()

    def test_unreliable_cache_and_inconsistent_usage(self):
        for invalid in ({}, {"prompt_cache_hit_tokens": 101, "prompt_cache_miss_tokens": -1}):
            data = completion()
            data["usage"] = dict(prompt_tokens=100, completion_tokens=20, **invalid)
            self.respond(data)
            result = agent.plan(QUESTION)
            self.assertEqual(result["usage"]["cost_cny"], 0.00036)
        for invalid in ({"total_tokens": 119}, {"completion_tokens": True}, {"prompt_tokens": -1}):
            data = completion()
            data["usage"].update(invalid)
            self.respond(data)
            self.assertTrue(agent.plan(QUESTION)["usage"]["reserved"])

    def test_balance_failure_no_retry_no_error_body(self):
        self.respond({"error": "untrusted details"}, code=402)
        result = agent.plan(QUESTION)
        self.assertFallback(result)
        self.assertIn("余额不足", result["reason"])
        self.assertIn("余额不足", agent.status()["last_error"])
        self.assertEqual(agent.status()["spent_cny"], 0)
        self.response.read.assert_not_called()
        self.connect.assert_called_once()

    def test_redirects_timeouts_and_invalid_json(self):
        self.respond("ignored redirect", code=302)
        self.assertFallback(agent.plan(QUESTION))
        self.connect.assert_called_once()
        self.response.status = 200
        self.response.read.side_effect = [TimeoutError("private details"), b"no", b"X" * 32769]
        for _ in range(3):
            result = agent.plan(QUESTION)
            self.assertFallback(result)
            self.assertNotIn("private", str(result) + str(agent.status()))
        self.assertEqual(self.connect.call_count, 4)
        self.assertEqual(agent.status()["spent_cny"], 0.04)

    def test_simultaneous_requests_reserve_only_once(self):
        self.env["DEEPSEEK_BUDGET_CNY"] = "0.01"
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(agent.plan, [QUESTION] * 6))
        self.assertEqual(sum(item["ok"] for item in results), 1)
        self.assertEqual(agent.status()["calls"], 1)
        self.connect.assert_called_once()

    def test_disabled_malformed_budget_count_limit_or_broken_ledger(self):
        for amount in ("0", "0.001", "-1", "NaN", "5e9"):
            self.env["DEEPSEEK_BUDGET_CNY"] = amount
            self.assertIn("预算", agent.plan(QUESTION)["reason"])
        self.env.pop("DEEPSEEK_BUDGET_CNY")
        with patch.object(agent, "MAX_CALLS", 0):
            self.assertIn("次数", agent.plan(QUESTION)["reason"])
        self.env["CIVIC_RUNTIME"] = str(self.folder / "deepseek.sqlite3")
        self.assertIn("账本", agent.plan(QUESTION)["reason"])
        self.connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
