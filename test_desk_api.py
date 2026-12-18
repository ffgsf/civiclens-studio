"""Exercise the actual HTTP routes without credentials or persistent task writes."""
import tempfile
import os
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import build_skills
from app import app


class DeskTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        context = patch.dict(os.environ, CIVIC_RUNTIME=tmp.name, CIVIC_NO_BGE="1")
        context.start()
        self.addCleanup(context.stop)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_skill_catalog_is_current(self):
        self.assertEqual(build_skills.OUTPUT.read_text(encoding="utf8"), build_skills.render())
        self.assertEqual(self.client.get('/api/desk/status').json()['desk'], 1)
        doc = (build_skills.ROOT/"skills"/"shoot-plan"/"SKILL.md").read_text(encoding="utf8")
        for altered in [doc.replace("make_srt", "write_file"), doc.replace("name:", "name: x\nname:")]:
            with self.assertRaises(ValueError):
                build_skills.parse(altered,"shoot-plan")

    def test_mcp_is_read_only(self):
        args = dict(name="query_tickets", topic="noise", street="江湾街道", days=7)
        data = self.client.post("/api/desk/civic", json=args).json()
        self.assertEqual((data["total"], data["previous"]), (28, 11))
        args["name"]="search_guides"
        docs = self.client.post("/api/desk/civic", json=args).json()["hits"]
        self.assertTrue(all(x["scope"]=="operator" for x in docs))
        self.assertIn("noise-route",[x["id"] for x in docs])
        self.assertFalse((Path(os.environ["CIVIC_RUNTIME"])/"checkpoints.db").exists())

    def test_bad_arguments_never_call_mcp(self):
        base = dict(name="query_tickets", topic="noise", street="", days=7)
        with patch("desk_api.tools_server.call") as call:
            for edits in [{"name":"approve"},{"street":"别处"},{"role":"supervisor"},{"days":True},{"days":31}]:
                self.assertEqual(self.client.post("/api/desk/civic", json=base|edits).status_code,422)
            self.assertEqual(self.client.post("/api/desk/civic", json=base,
                                              headers={"origin":"https://example.org"}).status_code,403)
            call.assert_not_called()

    def test_server_controls_model_menu(self):
        args = dict(goal="核对数字",skill="text-review",ready=["compare_facts"],done=["extract_text"])
        with patch("desk_api.desk_model.choose",return_value={"ok":True,"choice":"compare_facts"}) as select:
            for edits in [{"ready":["__proto__"]},{"ready":["query_tickets"]},{"done":["compare_facts"]},
                          {"description":"change routing"},{"skill":"unregistered"}]:
                self.assertEqual(self.client.post('/api/desk/choose',json=args|edits).status_code,422)
            select.assert_not_called()
            self.assertEqual(self.client.post('/api/desk/choose',json=args).status_code,200)
            self.assertEqual(list(select.call_args.args[1]),["compare_facts"])
            self.assertIn("原文",select.call_args.args[2][0])

if __name__=="__main__":
    unittest.main()
