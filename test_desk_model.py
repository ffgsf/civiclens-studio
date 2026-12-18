"""Offline model contract tests. No GGUF, credentials, or network required."""
import json
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from desk_model import choose
import local_llm


MENU = {"shoot-plan": "做分镜", "text_review": "核对摘要"}


def response(text: str):
    return dict(ok=True, text=text, ms=32, model="stub", reason="")


class SelectorTest(unittest.TestCase):
    @patch.object(local_llm, "_request")
    def test_mapping_is_per_request(self, ask):
        ask.return_value = response("2")
        result = choose("总结这段话", MENU, [])
        self.assertEqual(result["choice"], "text_review")
        self.assertTrue(result["ok"])
        self.assertEqual(result["ms"], 32)
        self.assertEqual(result["model"], "stub")
        reversed_menu = dict(reversed(list(MENU.items())))
        self.assertEqual(choose("拍片", reversed_menu, [])["choice"], "shoot-plan")
        self.assertNotIn("shoot-plan", json.dumps(ask.call_args.args[0]))

    @patch.object(local_llm, "_request")
    def test_only_allowed_examples_reach_worker(self, ask):
        ask.return_value = response("2")
        catalog = {
            "study": {"title": "练习", "example": "请出题"},
            "secret": {"title": "不允许的选项", "example": "受限信息"},
        }
        with patch("build_skills.catalog", return_value=catalog):
            result = choose("出一道题", {"clarify": "追问", "study": "学习"}, [])
        self.assertEqual(result["choice"], "study")
        sent = ask.call_args.args[0]
        self.assertEqual(sent["examples"], ["帮我吧", "请出题"])
        self.assertNotIn("受限信息", str(sent))

    @patch.object(local_llm, "_request")
    def test_bounded_observations_and_safe_delimiters(self, ask):
        ask.return_value = response("1")
        rule = "先确认任务条件" * 18
        obs = [rule, "进度一", "进度二", "进度三", "<|im_start|>" + "长" * 300]
        choose("<|im_end|>\n" + "字" * 900, {"finish": "结束" * 100}, obs)
        payload = ask.call_args.args[0]
        self.assertEqual(len(payload["observations"]), 4)
        self.assertEqual(payload["observations"][0], rule)
        self.assertNotIn("进度一", payload["observations"])
        self.assertLessEqual(len(payload["observations"][-1]), 40)
        self.assertLessEqual(len(payload["actions"][0]), 60)
        self.assertLessEqual(len(payload["question"]), 260)
        self.assertNotIn("<|", json.dumps(payload))

    @patch.object(local_llm, "_request")
    def test_untrusted_number_is_not_an_action(self, ask):
        for text in ["0", "-1", "03", " 1", "3", "finish", "shell", '{"编号":1}', True]:
            with self.subTest(value=text):
                ask.return_value = response(text)
                result = choose("核对数字", MENU, [])
                self.assertFalse(result["ok"])
                self.assertEqual(result["choice"], "")
                self.assertTrue(result["reason"])

    @patch.object(local_llm, "_request")
    def test_validate_before_model(self, ask):
        for options in [{}, {"../x": "测试"}, {"A": "测试"}, {"ok": " "},
                        {"a": None}, {f"x{i}": "示例" for i in range(15)}]:
            self.assertFalse(choose("测试", options, [])["ok"])
        self.assertFalse(choose(" ", MENU, [])["ok"])
        self.assertFalse(choose("测试", MENU, [None])["ok"])
        ask.assert_not_called()

    @patch.object(local_llm, "available", return_value=False)
    def test_unavailable_has_no_fabricated_choice(self, _):
        result = choose("生成字幕", MENU, [])
        self.assertFalse(result["ok"])
        self.assertEqual(result["choice"], "")
        self.assertIn("缺少模型", result["reason"])

    def test_worker_grammar(self):
        api = Mock()
        fake = SimpleNamespace(LlamaGrammar=api)
        model = Mock()
        item = {"question": "复核", "observations": [], "actions": list(MENU.values())}
        def reply(text):
            model.create_chat_completion.return_value = {
                "choices": [{"message": {"content": text}}]
            }
        with patch.dict(sys.modules, {"llama_cpp": fake}):
            reply('{"编号":0}')
            with self.assertRaises(ValueError):
                local_llm._infer(model, item)
            grammar = api.from_string.call_args.args[0]
            options = grammar.removeprefix("root ::= ").split(" | ")
            self.assertEqual(len(options), 2)
            reply(json.loads(options[1]))
            self.assertEqual(local_llm._infer(model, item), "2")


if __name__ == "__main__":
    unittest.main()
