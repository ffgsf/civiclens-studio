"""Run with python -B petshop/check_store.py. No live server or shop data involved."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import secrets
import tempfile
from threading import Barrier
import time
import unittest
from unittest.mock import patch

import server
import store


BASE = "http://127.0.0.1:18766"


def rid():
    return secrets.token_hex(12)


def line(item, qty=1):
    return dict(id=item["id"], qty=qty, price=item["price"], version=item["version"])


def select(items, key):
    return next(x for x in items if x["id"] == key)


class StoreTest(unittest.TestCase):
    def test_empty_catalog_for_new_store(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'clean.db'
            c=server.make_app(path).test_client()
            data=dict(shop="新店",password=rid(),sample=False)
            self.assertEqual(c.post('/api/setup',base_url=BASE,json=data).status_code,200)
            self.assertEqual(server.make_app(path).test_client().get('/api/catalog',base_url=BASE).json["items"],[])

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        # Crossing local midnight must not split the ordinary sale/refund tests.
        clock = patch.object(store, "stamp", return_value="2026-12-19 12:00:00")
        clock.start()
        self.addCleanup(clock.stop)
        self.db = Path(tmp.name) / "store.sqlite3"
        self.app = server.make_app(self.db)
        self.app.testing = True
        self.owner = self.app.test_client()
        self.customer = self.app.test_client()
        self.name = "模拟宠物店"
        self.password = secrets.token_urlsafe(20)
        self.init = dict(shop=self.name, password=self.password)
        self.csrf = self.request(self.owner, "setup", self.init)["csrf"]

    def request(self, client, route, body=None, csrf="", status=200, origin=BASE):
        headers = {"X-CSRF": csrf} if csrf else {}
        kwargs = dict(base_url=origin, headers=headers)
        path = "/api/" + route
        resp = client.get(path, **kwargs) if body is None else client.post(path, json=body, **kwargs)
        self.assertEqual(resp.status_code, status, (route, (resp.json or {}).get("error")))
        if status >= 400:
            self.assertTrue(resp.json["error"])
        return resp.json

    def admin(self, route, body, status=200):
        return self.request(self.owner, route, body, self.csrf, status)

    def desk(self):
        return self.request(self.owner, "desk")

    def item(self, key="P004"):
        return select(self.desk()["items"], key)

    def cashier(self):
        password = secrets.token_urlsafe(20)
        self.admin("settings", dict(shop=self.name, cashierPassword=password))
        args = dict(role="cashier", password=password)
        client = self.app.test_client()
        session = self.request(client, "login", args)
        self.assertEqual(session["role"], "cashier")
        return client, session["csrf"], args

    def test_initial_setup_once_and_owner_session(self):
        session = self.request(self.owner, "session")
        self.assertEqual((session["role"], session["setup"], session["shop"]),
                         ("admin", False, self.name))
        self.request(self.customer, "setup", self.init, status=403)
        self.request(self.customer, "desk", status=401)
        self.request(self.customer, "sale", {}, status=401)
        self.request(self.owner, "settings", dict(shop="未提交"), status=403)
        self.assertEqual(self.request(self.customer, "catalog")["shop"], self.name)
        public = self.request(self.customer, "catalog")["items"]
        self.assertNotIn("active", public[0])
        self.assertNotIn("startVersion", public[0])
        self.admin("logout", {})
        self.request(self.owner, "desk", status=401)
        new = self.request(self.owner, "login", dict(role="admin", password=self.password))
        self.assertNotEqual(new["csrf"], self.csrf)
        self.admin("settings", dict(shop="旧会话"), 403)

    def test_public_mode_separate_from_local_setup(self):
        origin = "https://demo.example.org"
        other_db = self.db.with_name("web.sqlite3")
        web = server.make_app(other_db, origin=origin).test_client()
        self.request(web, "setup", self.init, status=403, origin=origin)
        self.request(web, "quotes", {"requestId":rid(), "items":[]}, status=409, origin=origin)
        self.request(server.make_app(other_db).test_client(), "setup", self.init)
        self.assertEqual(self.request(web, "catalog", origin=origin)["shop"], self.name)
        login = dict(role="admin", password=self.password)
        r = web.post("/api/login", base_url=origin, json=login)
        self.assertEqual(r.status_code, 200)
        for flag in ["__Host-paw=", "Secure", "HttpOnly", "SameSite=Strict"]:
            self.assertIn(flag, r.headers["Set-Cookie"])
        self.assertFalse(self.request(web, "session", origin=origin)["local"])

    def test_cashier_role_and_password_reset(self):
        cashier, csrf, credentials = self.cashier()
        item = self.item()
        self.request(cashier, "item", item | {"price":1}, csrf, 403)
        self.request(cashier, "settings", {"shop":"临时"}, csrf, 403)
        self.assertEqual(self.item()["price"], 650)
        body = dict(requestId=rid(), items=[line(item)], cash=1000)
        receipt = self.request(cashier, "sale", body, csrf)
        self.assertEqual(receipt["role"], "cashier")
        self.request(cashier, "refund", {"id":receipt["id"]}, csrf, 403)
        self.assertFalse(self.desk()["orders"][0]["refunded"])
        password = secrets.token_urlsafe(20)
        self.admin("settings", dict(shop="新店名", cashierPassword=password))
        self.request(cashier, "desk", status=401)
        self.request(cashier, "login", credentials, status=401)
        logged_in = self.request(cashier, "login", credentials | {"password":password})
        self.assertEqual(logged_in["shop"], "新店名")
        self.assertNotEqual(csrf, logged_in["csrf"])

    def test_admin_catalog_and_stale_prices(self):
        new = self.item() | dict(id="T008", name="猫薄荷玩具", price=990, stock=3, version=0)
        self.admin("item", new)
        item = self.item(new["id"])
        self.assertEqual(item["version"], 1)
        body = dict(requestId=rid(), items=[line(item)])
        code = self.request(self.customer, "quotes", body)["code"]
        self.admin("item", item | dict(price=1190))
        self.admin("item", item | dict(price=1290), 409)
        self.request(self.owner, "quote?code="+code, status=409)
        self.admin("sale", body | dict(cash=2000), 409)
        current = self.item(new["id"])
        self.assertEqual((current["price"], current["stock"]), (1190, 3))
        self.admin("item", current | dict(active=False))
        self.assertNotIn(item["id"], [x["id"] for x in self.request(self.customer, "catalog")["items"]])
        self.admin("sale", dict(requestId=rid(), items=[line(current)], cash=2000), 409)
        self.assertEqual(self.desk()["orders"], [])

    def test_price_quantity_and_service_contracts(self):
        goods = self.item()
        service = self.item("S004")
        a = line(goods)
        self.admin("item", service | {"stock":1}, 400)
        for lines, status in [([a | {"price":1}], 409), ([a | {"qty":0}], 400),
                              ([a | {"qty":True}], 400), ([a | {"qty":1.5}], 400),
                              ([a, a], 400), ([a | {"version":999}], 409),
                              ([line(service), line(goods, goods["stock"]+1)], 409)]:
            with self.subTest(lines=lines):
                self.admin("sale", dict(requestId=rid(), items=lines, cash=100000), status)
        self.admin("sale", dict(requestId=rid(), items=[a], cash=1000, total=1), 400)
        self.assertEqual(self.desk()["orders"], [])
        self.assertEqual(self.item(), goods)
        self.assertEqual(self.item("S004"), service)

    def test_quote_checkout_rollback_replay_and_refund(self):
        body = dict(requestId=rid(), items=[line(self.item(), 2), line(self.item("S004"))])
        quote = self.request(self.customer, "quotes", body)
        self.assertRegex(quote["code"], r"^[0-9]{6}$")
        self.assertEqual(quote, self.request(self.customer, "quotes", body))
        self.request(self.customer, "quotes", body | {"items":body["items"][:1]}, status=409)
        self.assertEqual(self.item()["stock"], 25)
        lookup = "quote?code=" + quote["code"]
        self.request(self.customer, lookup, status=401)
        pay = dict(requestId=rid(), code=quote["code"], cash=3000, items=body["items"])
        self.admin("sale", pay | {"items":body["items"][:1]}, 409)
        self.admin("sale", pay | {"cash":2499}, 400)
        self.assertEqual(self.request(self.owner, lookup)["total"], 2500)
        order = self.admin("sale", pay)
        self.assertEqual((order["total"], order["change"]), (2500, 500))
        self.assertEqual(self.admin("sale", pay), order)
        self.admin("sale", pay | {"cash":4000}, 409)
        self.admin("sale", pay | {"requestId":rid()}, 409)
        self.request(self.owner, lookup, status=409)
        self.assertEqual(self.item()["stock"], 23)
        self.assertIsNone(self.item("S004")["stock"])
        for _ in range(2):
            self.admin("refund", {"id":order["id"]})
        self.assertTrue(self.admin("sale", pay)["refunded"])
        self.assertEqual(self.item()["stock"], 25)
        self.assertIsNone(self.item("S004")["stock"])
        self.assertEqual(len(self.desk()["orders"]), 1)
        summary = self.desk()["summary"]
        self.assertEqual([summary[k] for k in ("sales","refunds","gross","returned","cash")],
                         [1, 1, 2500, 2500, 0])

    def test_quote_expires_without_holding_stock(self):
        item = self.item()
        body = dict(requestId=rid(), items=[line(item)])
        now = int(time.time())
        with patch.object(store.time, "time", return_value=now):
            quote = self.request(self.customer, "quotes", body)
        self.assertEqual(quote["expires"], now+900)
        with patch.object(store.time, "time", return_value=quote["expires"]):
            self.request(self.owner, "quote?code="+quote["code"], status=409)
            self.admin("sale", body | dict(cash=1000, code=quote["code"]), 409)
        self.assertEqual(self.item(), item)

    def test_last_unit_concurrent_checkout(self):
        cashier, token, _ = self.cashier()
        self.admin("item", self.item() | {"stock":1})
        item = self.item()
        gate = Barrier(2, timeout=10)

        def sell(client, csrf):
            body = dict(requestId=rid(), items=[line(item)], cash=1000)
            gate.wait()
            return client.post("/api/sale", json=body, base_url=BASE, headers={"X-CSRF":csrf})

        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(sell, self.owner, self.csrf)
            b = pool.submit(sell, cashier, token)
            results = [a.result(), b.result()]
        self.assertEqual(sorted(r.status_code for r in results), [200, 409])
        self.assertEqual(self.item()["stock"], 0)
        self.assertEqual(len(self.desk()["orders"]), 1)
        self.assertEqual(self.desk()["summary"]["cash"], 650)

    def test_restart_then_next_day_refund_preserves_receipt(self):
        body = dict(requestId=rid(), items=[line(self.item())], cash=1000)
        with patch.object(store, "stamp", return_value="2026-12-19 23:59:59"):
            receipt = self.admin("sale", body)
        self.admin("item", self.item() | {"price":850, "name":"改名猫条"})
        self.app = server.make_app(self.db)
        self.owner = self.app.test_client()
        self.csrf = self.request(self.owner, "login", dict(role="admin", password=self.password))["csrf"]
        self.assertEqual(self.admin("sale", body), receipt)
        self.assertEqual((self.item()["price"], self.item()["stock"]), (850, 24))
        with patch.object(store, "stamp", return_value="2026-12-20 00:00:00"):
            self.admin("refund", {"id":receipt["id"]})
            summary = self.desk()["summary"]
            self.assertEqual((summary["date"], summary["sales"], summary["refunds"], summary["cash"]),
                             ("2026-12-20", 0, 1, -650))
        with patch.object(store, "stamp", return_value="2026-12-19 23:59:59"):
            self.assertEqual(self.desk()["summary"]["cash"], 650)
        self.assertEqual(self.item()["stock"], 25)
        stored = self.desk()["orders"][0]
        self.assertEqual(stored["lines"], receipt["lines"])
        self.assertEqual(stored["refundTime"], "2026-12-20 00:00:00")


if __name__ == "__main__":
    unittest.main(verbosity=2)
