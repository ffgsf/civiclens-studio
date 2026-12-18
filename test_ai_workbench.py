"""No paid requests. Every test uses a temporary ledger, fake credentials and fake HTTPS."""

from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import ai_workbench as work
import deepseek_agent as cloud


SAMPLE = "试验片段乙。2026-12-18 完成了首轮测试，其中有 3 题需要复查。"
ANSWER = "模拟生成结果甲。"
MODES = {"summary", "rewrite", "translate", "todo", "quiz", "interview", "storyboard", "imageprompt"}


def completion(content=ANSWER, finish="stop"):
    return {
        "model": "deepseek-flash",
        "choices": [{"finish_reason": finish, "message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 150, "prompt_cache_hit_tokens": 100,
                  "prompt_cache_miss_tokens": 50, "completion_tokens": 230, "total_tokens": 380},
    }


class OfflineCase(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(TemporaryDirectory(prefix="civic-writing-"))
        self.folder = Path(tmp)
        self.env = {"CIVIC_RUNTIME": tmp, "DEEPSEEK_API_KEY": "fake-only-not-a-key"}
        self.enterContext(patch.object(cloud, "os", SimpleNamespace(environ=self.env)))
        self.https = self.enterContext(patch.object(cloud.http.client, "HTTPSConnection"))
        self.connection = self.https.return_value
        self.reply = self.connection.getresponse.return_value
        self.reply.status = 200
        self.respond(completion())

    def respond(self, data):
        self.reply.read.return_value = json.dumps(data).encode()

    def assertRejected(self, result):
        self.assertFalse(result["ok"])
        self.assertEqual(result["text"], "")
        self.assertTrue(result["reason"])
        for item in (SAMPLE, ANSWER, "fake-only-not-a-key", "provider-internal-details"):
            self.assertNotIn(item, str(result))


class WritingTests(OfflineCase):
    def test_all_eight_modes_have_distinct_fixed_prompts_and_no_tools(self):
        self.assertEqual(set(work.PROMPTS), MODES)
        seen = set()
        for mode in sorted(MODES):
            result = work.generate(mode, SAMPLE)
            self.assertEqual(set(result), {"ok", "text", "reason", "usage", "model", "ms"})
            self.assertTrue(result["ok"])
            self.assertEqual(result["text"], ANSWER)
            self.assertEqual(result["model"], "deepseek-flash")
            self.assertGreaterEqual(result["ms"], 0)
            self.assertEqual(result["usage"]["cost_cny"], 0.001944)
            self.https.assert_called_with("api.deepseek.com", timeout=25)
            method, route, raw, headers = self.connection.request.call_args.args
            self.assertEqual((method, route), ("POST", "/chat/completions"))
            self.assertTrue(headers["Authorization"].startswith("Bearer "))
            packet = json.loads(raw)
            self.assertEqual(packet["model"], result["model"])
            self.assertEqual(packet["thinking"], {"type": "disabled"})
            self.assertFalse(packet["stream"])
            self.assertEqual(packet["max_tokens"], 450)
            self.assertNotIn("tools", packet)
            self.assertEqual(packet["tool_choice"], "none")
            self.assertEqual(packet["messages"], [
                {"role": "system", "content": work.SYSTEM + work.PROMPTS[mode]},
                {"role": "user", "content": SAMPLE},
            ])
            self.assertNotIn(ANSWER.encode(), raw)
            self.assertNotIn(self.env["DEEPSEEK_API_KEY"].encode(), raw)
            seen.add(packet["messages"][0]["content"])
        self.assertEqual(len(seen), 8)
        self.assertEqual(self.https.call_count, 8)
        self.assertEqual(cloud.status()["calls"], 8)

    def test_only_current_draft_is_sent_and_no_content_is_persisted(self):
        work.generate("summary", SAMPLE)
        next_draft = "第二份测试材料。"
        work.generate("rewrite", next_draft)
        sent = self.connection.request.call_args.args[2]
        self.assertNotIn(SAMPLE.encode(), sent)
        self.assertNotIn(ANSWER.encode(), sent)
        self.assertIn(next_draft.encode(), sent)
        self.assertEqual([p.name for p in self.folder.iterdir()], ["deepseek.sqlite3"])
        ledger = cloud._path().read_bytes()
        for secret in (SAMPLE, ANSWER, next_draft, self.env["DEEPSEEK_API_KEY"]):
            self.assertNotIn(secret.encode(), ledger)
            self.assertNotIn(secret, str(cloud.status()))

    def test_length_type_and_mode_limits_are_checked_before_reading_credentials(self):
        with patch.object(cloud, "_key") as key:
            for mode, text in [([], SAMPLE), ("ad-hoc", SAMPLE), ("summary", None),
                               ("translate", "  \n"), ("todo", "\0"), ("quiz", "\ud800"),
                               ("interview", "字" * 1801)]:
                self.assertRejected(work.generate(mode, text))
            key.assert_not_called()
        self.https.assert_not_called()
        self.assertTrue(work.generate("rewrite", "字" * 1800)["ok"])
        self.assertTrue(work.generate("translate", "A")["ok"])

    def test_sensitive_text_stays_local_and_free(self):
        samples = [
            "姓名：某某", "身份证号见附件", "我住在示例路 12 号", "联系 demo@example.org",
            "电话 １３８－００００－００００", "号码 1\u200b38 0000 0000",
            "银行卡 0000 1111 2222 3333", "密码在这里", "微信号：example",
            "https://example.org/", "API_KEY=example", "sk-fake-example-only",
            "Authorization: Bearer example-only", "-----BEGIN " + "PRIVATE KEY-----",
            "C:" + r"\Users\example\draft.txt", "/home/" + "example/personal-note",
        ]
        with patch.object(cloud, "_key") as key:
            for text in samples:
                with self.subTest(sample=text):
                    result = work.generate("summary", text)
                    self.assertRejected(result)
                    self.assertIn("未发送", result["reason"])
                    self.assertNotIn(text, result["reason"])
            key.assert_not_called()
        self.https.assert_not_called()
        self.assertFalse(cloud._path().exists())

    def test_no_key_or_no_budget_means_no_request(self):
        self.env["DEEPSEEK_API_KEY"] = ""
        self.assertRejected(work.generate("quiz", SAMPLE))
        self.env.update(DEEPSEEK_API_KEY="fake", DEEPSEEK_BUDGET_CNY="0")
        self.assertIn("预算", work.generate("summary", SAMPLE)["reason"])
        self.assertEqual(cloud.status()["calls"], 0)
        self.https.assert_not_called()

    def test_model_tool_requests_and_malformed_responses_are_rejected(self):
        for field in ("tool_calls", "server_tool_calls", "function_call", "refusal"):
            data = completion()
            data["choices"][0]["message"][field] = [{"name": "not_a_valid_tool"}]
            self.respond(data)
            self.assertRejected(work.generate("todo", SAMPLE))
        data = completion()
        data["choices"].append(data["choices"][0])
        variants = [data, {"model": cloud.MODEL, "choices": []},
                    {**completion(), "model": "unrequested-model"},
                    completion(None), completion([]), completion(" "), completion("\udfff"),
                    completion(finish="tool_calls"), completion(finish="content_filter")]
        for data in variants:
            self.respond(data)
            self.assertRejected(work.generate("summary", SAMPLE))
        self.assertEqual(self.https.call_count, len(variants) + 4)

    def test_truncation_and_bad_format_still_count_tokens(self):
        self.respond(completion(finish="length"))
        result = work.generate("translate", SAMPLE)
        self.assertRejected(result)
        self.assertIn("450", result["reason"])
        self.assertEqual(cloud.status()["spent_cny"], 0.001944)
        self.respond(completion("  "))
        self.assertRejected(work.generate("rewrite", SAMPLE))
        self.assertEqual(cloud.status()["spent_cny"], 0.003888)

    def test_http_failure_and_timeout_are_not_retried_or_echoed(self):
        for code in (401, 402, 429):
            self.reply.status = code
            self.reply.read.return_value = b"provider-internal-details"
            result = work.generate("summary", SAMPLE)
            self.assertRejected(result)
            self.assertEqual(result["usage"]["cost_cny"], 0)
            if code == 402:
                self.assertIn("余额不足", cloud.status()["last_error"])
        self.reply.status = 302
        self.assertRejected(work.generate("quiz", SAMPLE))
        self.reply.read.assert_not_called()
        self.reply.status = 200
        self.reply.read.side_effect = [TimeoutError("provider-internal-details"), b"bad json", b"x" * 32769]
        for _ in range(3):
            self.assertRejected(work.generate("quiz", SAMPLE))
        self.assertEqual(self.https.call_count, 7)
        self.assertEqual(cloud.status()["spent_cny"], 0.04)

    def test_missing_usage_holds_the_reserve_and_blocks_the_planner(self):
        self.env["DEEPSEEK_BUDGET_CNY"] = "0.01"
        data = completion()
        data.pop("usage")
        self.respond(data)
        result = work.generate("interview", SAMPLE)
        self.assertRejected(result)
        self.assertTrue(result["usage"]["reserved"])
        self.assertEqual(result["usage"]["cost_cny"], 0.01)
        self.assertIn("预算", cloud.plan("路灯不亮应该找谁？")["reason"])
        self.https.assert_called_once()

    def test_planner_and_workbench_share_the_call_count(self):
        self.reply.status = 429
        with patch.object(cloud, "MAX_CALLS", 1):
            self.assertFalse(cloud.plan("路灯不亮应该找谁？")["ok"])
            self.assertIn("次数", work.generate("quiz", SAMPLE)["reason"])
        self.https.assert_called_once()

    def test_budget_overrun_is_visible_and_blocks_next_request(self):
        self.env["DEEPSEEK_BUDGET_CNY"] = "0.01"
        data = completion()
        data["usage"] = {"prompt_tokens": 3450, "completion_tokens": 450}
        self.respond(data)
        response = work.generate("summary", SAMPLE)
        self.assertRejected(response)
        self.assertIn("超过预留", response["reason"])
        self.assertEqual(cloud.status()["spent_cny"], 0.0105)
        self.assertIn("预算", work.generate("summary", SAMPLE)["reason"])
        self.https.assert_called_once()

    def test_missing_cache_counts_price_all_inputs_at_the_uncached_rate(self):
        data = completion()
        data["usage"] = {"prompt_tokens": 100, "completion_tokens": 450}
        self.respond(data)
        result = work.generate("summary", SAMPLE)
        self.assertTrue(result["ok"])
        self.assertEqual(result["usage"]["cost_cny"], 0.0038)

    def test_concurrent_writers_cannot_spend_the_same_last_reserve(self):
        self.env["DEEPSEEK_BUDGET_CNY"] = "0.01"
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda mode: work.generate(mode, SAMPLE), MODES))
        self.assertEqual(sum(r["ok"] for r in results), 1)
        self.https.assert_called_once()


class WritingApiTests(OfflineCase):
    """Exercise the actual ASGI routes without creating any workflow database."""

    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        spec = spec_from_file_location("_writing_test_app", Path(__file__).with_name("app.py"))
        module = module_from_spec(spec)
        previous = sys.modules.get("workflow")
        sys.modules["workflow"] = SimpleNamespace()
        try:
            spec.loader.exec_module(module)
        finally:
            if previous is None:
                sys.modules.pop("workflow")
            else:
                sys.modules["workflow"] = previous
        cls.client = cls.enterClassContext(TestClient(module.app))

    def setUp(self):
        super().setUp()
        self.url = "/api/workbench"
        self.payload = {"mode": "summary", "text": SAMPLE, "consent": True}

    def test_status_is_local_and_post_requires_fresh_consent(self):
        status = self.client.get(self.url)
        self.assertEqual(status.status_code, 200)
        self.assertTrue(status.json()["configured"])
        self.assertEqual(status.json()["calls"], 0)
        self.assertNotIn("fake-only-not-a-key", status.text)
        self.https.assert_not_called()
        reply = self.client.post(self.url, json=self.payload)
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(reply.headers["cache-control"], "no-store")
        self.assertEqual(reply.json()["text"], ANSWER)
        self.assertNotIn(SAMPLE, str(reply.json()))
        self.assertEqual(self.client.get(self.url).json()["spent_cny"], 0.001944)
        self.assertEqual(self.client.post(self.url, json={"mode": "todo", "text": SAMPLE}).status_code, 422)
        self.https.assert_called_once()

    def test_invalid_consent_fields_lengths_and_unknown_modes_are_not_echoed(self):
        cases = [{"mode": "summary", "text": SAMPLE}, [SAMPLE], {**self.payload, "history": [SAMPLE]},
                 {**self.payload, "text": SAMPLE * 100}, {**self.payload, "text": [SAMPLE]},
                 {**self.payload, "text": " \n"}, {**self.payload, "mode": "custom"}]
        cases.extend({**self.payload, "consent": v} for v in [None, False, "true", 1, ["yes"]])
        with patch.object(work, "generate") as generate:
            for payload in cases:
                r = self.client.post(self.url, json=payload)
                self.assertEqual(r.status_code, 422)
                self.assertNotIn(SAMPLE, str(r.json()))
            generate.assert_not_called()
        self.https.assert_not_called()

    def test_json_limits_and_origin_are_checked_before_work_starts(self):
        json_header = {"Content-Type": "application/json"}
        for data, headers, expected in [
            (SAMPLE, {"Content-Type": "text/plain"}, 415),
            (SAMPLE, json_header, 422),
            ("x" * 24001, json_header, 413),
            (json.dumps(self.payload), {**json_header, "Origin": "https://example.org"}, 403),
        ]:
            r = self.client.post(self.url, content=data.encode(), headers=headers)
            self.assertEqual(r.status_code, expected)
            self.assertNotIn(SAMPLE, str(r.json()))
        self.https.assert_not_called()

    def test_sensitive_input_and_unexpected_failure_do_not_disclose_notes(self):
        blocked = self.client.post(self.url, json={**self.payload, "text": SAMPLE + "姓名：甲"})
        self.assertEqual(blocked.status_code, 200)
        self.assertRejected(blocked.json())
        with patch.object(work, "generate", side_effect=RuntimeError(SAMPLE)):
            failed = self.client.post(self.url, json=self.payload)
            self.assertEqual(failed.status_code, 503)
            self.assertNotIn(SAMPLE, str(failed.json()))
        self.assertFalse(cloud._path().exists())
        self.https.assert_not_called()

    def test_duplicate_json_fields_are_not_allowed(self):
        for first in ('"consent":false', '"text":"another note"', '"mode":"todo"'):
            body = "{" + first + "," + json.dumps(self.payload)[1:]
            r = self.client.post(self.url, content=body.encode(), headers={"Content-Type": "application/json"})
            self.assertEqual(r.status_code, 422)
            self.assertNotIn(SAMPLE, str(r.json()))
        self.https.assert_not_called()
        self.assertFalse(cloud._path().exists())


if __name__ == "__main__":
    unittest.main()
