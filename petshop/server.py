"""Local-first storefront. SQLite accepts a sale and its stock change together."""
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.exceptions import HTTPException
import store as st

HERE=Path(__file__).resolve().parent
PORT=18766
LIFE=8*3600

def make_app(path, origin=None, port=PORT):
    st.initialize(path)
    app=Flask(__name__,static_folder=None)
    app.config["MAX_CONTENT_LENGTH"]=24000
    public=bool(origin)
    if public and not re.fullmatch(r'https://[a-zA-Z0-9.-]+',origin):
        raise ValueError("PET_ORIGIN 必须是 https:// 加域名，不带路径")
    expected=origin if public else f"http://127.0.0.1:{port}"
    cookie="__Host-paw" if public else "paw_session"
    attempts={}

    @app.before_request
    def check_origin():
        st.require(request.host==expected.split("//",1)[1],"请使用正确的店铺地址",403)
        if request.method=="POST":
            st.require(request.mimetype=="application/json","只接受 JSON",415)
            st.require(request.headers.get('Origin',expected)==expected,"请从本站提交",403)

    @app.after_request
    def harden(resp):
        resp.headers.update({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
          "Referrer-Policy":"no-referrer","Content-Security-Policy":
          "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'"})
        return resp

    @app.errorhandler(st.Problem)
    def problem(exc):
        return jsonify(error=str(exc)),exc.status

    @app.errorhandler(HTTPException)
    def invalid(exc):
        return jsonify(error="请求格式或路径有误"),exc.code

    @app.errorhandler(sqlite3.Error)
    def storage(_):
        return jsonify(error="本地账本暂不可用，请核对后使用原请求重试"),503

    @app.get("/")
    @app.get("/<name>")
    def page(name="index.html"):
        st.require(name in ("index.html","visit.css","visit.js","desk.html","desk.css","desk.js","pets.svg"),"页面不存在",404)
        return send_from_directory(HERE/"ui",name)

    @app.route("/api/<name>", methods=["GET","POST"])
    def route(name):
        write=request.method=="POST"
        st.require(name in (("setup","login","logout","settings","item","sale","refund","quotes")
                      if write else ("catalog","session","desk","quote","health")),"请求路径无效",404)
        if name=="health":
            return jsonify(service="pawdesk",version=1)
        data=request.get_json() if write else {}
        st.require(type(data) is dict)
        db=st.connect(path)
        try:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            cfg=dict(db.execute("SELECT k,v FROM settings"))
            now=int(time.time())
            token=request.cookies.get(cookie,"")
            user=db.execute("SELECT role,csrf FROM sessions WHERE token=? AND expires>?",(token,now)).fetchone()
            role,csrf=tuple(user) if user else ("","")
            local=not public and request.remote_addr=="127.0.0.1"
            def session():
                return dict(setup=not cfg.get("admin"),role=role,csrf=csrf,
                    shop=cfg.get("shop","爪印小店"),cashier=bool(cfg.get("cashier")),local=local)
            def set_value(k,v):
                cfg[k]=v
                db.execute("INSERT OR REPLACE INTO settings VALUES(?,?)",(k,v))
            def passwd(raw):
                st.require(isinstance(raw,str) and 8<=len(raw)<=96 and raw.strip(),"密码长度为 8 到 96 个字符")
                return generate_password_hash(raw)
            if name not in ("setup","login","catalog","session","quotes"):
                st.require(role,"登录已过期，请重新登录",401)
                if write:
                    st.require(request.headers.get("X-CSRF")==csrf,"登录已变化，请刷新页面",403)
                if name in ("settings","item","refund"):
                    st.require(role=="admin","仅管理员可操作",403)
            if name=="session":
                out=session()
            elif name=="catalog":
                out=dict(shop=session()["shop"],items=st.catalog(db))
            elif name=="quotes":
                st.require(cfg.get("admin"),"店铺暂未开通取单",409)
                out=st.quote(db,data)
            elif name in ("setup","login"):
                if name=="setup":
                    st.require(local and not cfg.get("admin"),"仅限本机首次初始化",403)
                    sample=data.pop("sample",True)
                    st.require(type(sample) is bool)
                    st.fields(data,"shop password")
                    set_value("shop",st.text(data["shop"],30))
                    set_value("admin",passwd(data["password"]))
                    if not sample:
                        db.execute("DELETE FROM items")
                    role="admin"
                else:
                    st.fields(data,"role password")
                    role=data["role"]
                    st.require(role in ("admin","cashier") and type(data["password"]) is str and len(data["password"])<=96)
                    attempts[role]=[t for t in attempts.get(role,[]) if t>now-60]
                    st.require(len(attempts[role])<8,"尝试过于频繁，请稍后再试",429)
                    if not cfg.get(role) or not check_password_hash(cfg[role],data["password"]):
                        attempts[role].append(now)
                        raise st.Problem("身份或密码不正确",401)
                    attempts[role]=[]
                db.execute("DELETE FROM sessions WHERE token=? OR expires<=?",(token,now))
                token,csrf=secrets.token_urlsafe(32),secrets.token_urlsafe(24)
                db.execute("INSERT INTO sessions VALUES(?,?,?,?)",(token,role,csrf,now+LIFE))
                out=session()
            elif name=="settings":
                st.require(set(data)<=set(("shop","cashierPassword")) and "shop" in data)
                set_value("shop",st.text(data["shop"],30))
                if data.get("cashierPassword") not in ("",None):
                    set_value("cashier",passwd(data["cashierPassword"]))
                    db.execute("DELETE FROM sessions WHERE role='cashier'")
                out=session()
            elif name=="logout":
                db.execute("DELETE FROM sessions WHERE token=?",(token,))
                role=csrf=""
                out=session()
            elif name=="desk":
                out=dict(items=st.catalog(db,role=="admin"),summary=st.summary(db),
                         orders=[st.order(r) for r in db.execute("SELECT * FROM sales ORDER BY rowid DESC LIMIT 100")])
            elif name=="quote":
                out=st.lookup(db,request.args.get("code",""))
            elif name=="item":
                out=st.save_item(db,data)
            elif name=="sale":
                out=st.sale(db,data,role)
            elif name=="refund":
                out=st.refund(db,data)
            response=jsonify(out)
            if name in ("login","setup","logout"):
                response.set_cookie(cookie,token if role else "",httponly=True,secure=public,
                                    samesite="Strict",max_age=LIFE if role else 0)
            db.commit()
            return response
        finally:
            db.close()
    return app

def location():
    default=Path(os.environ.get("LOCALAPPDATA",str(Path.home())))/"PawDesk"
    root=Path(os.environ.get("PAW_DATA",str(default)))
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    return root/"store.sqlite3"

def main():
    import argparse
    import sys
    import webbrowser
    from urllib.request import build_opener,ProxyHandler
    from waitress import serve
    parser=argparse.ArgumentParser()
    parser.add_argument("--no-browser",action="store_true")
    parser.add_argument("--port",type=int,default=PORT)
    parser.add_argument("--init",action="store_true",help="在服务器终端设置初始店名和管理员密码")
    args=parser.parse_args()
    if os.name!="nt":
        os.umask(0o077)
    path=location()
    if args.init:
        from getpass import getpass
        client=make_app(path,port=args.port).test_client()
        shop=input("店名：").strip()
        password=getpass("首次管理员密码（8 至 96 位）：")
        if password!=getpass("再输入一次："):
            sys.exit("两次密码不一致。")
        result=client.post("/api/setup",base_url=f"http://127.0.0.1:{args.port}",json={"shop":shop,"password":password,"sample":False})
        if result.status_code!=200:
            sys.exit(result.json["error"])
        client.post("/api/logout",base_url=f"http://127.0.0.1:{args.port}",json={},headers={"X-CSRF":result.json["csrf"]})
        print("已初始化，在线模式请配置 PET_ORIGIN。")
        return
    url=f"http://127.0.0.1:{args.port}"
    origin=os.getenv("PET_ORIGIN")
    if not origin and not args.no_browser:
        import json
        try:
            with build_opener(ProxyHandler({})).open(url+"/api/health",timeout=0.6) as r:
                running=json.load(r).get("service")=="pawdesk"
        except Exception:
            running=False
        if running:
            webbrowser.open(url+"/desk.html")
            return
    app=make_app(path,origin=origin,port=args.port)
    print("爪印小店 · 关闭这个窗口将停止店铺服务。",flush=True)
    print("店员和店主", (origin or url)+"/desk.html", "\n顾客选购", (origin or url)+"/index.html",flush=True)
    if not args.no_browser and not origin:
        from threading import Timer
        Timer(1.1,webbrowser.open,args=(url+"/desk.html",)).start()
    serve(app,host="127.0.0.1",port=args.port,threads=6,max_request_body_size=32768,clear_untrusted_proxy_headers=True)

if __name__=="__main__":
    main()
