"""Single-store POS. Amounts are integer fen, stock is never held by a quote."""
from datetime import datetime, timezone, timedelta
import json
import re
import secrets
import sqlite3
import time

ZONE = timezone(timedelta(hours=8))
SAMPLE = [
    ("P001","鲜鸡成猫粮 1.5kg","主粮",8900,12,"袋","cat"),
    ("P002","小型犬全价粮 2kg","主粮",9800,8,"袋","dog"),
    ("P003","三文鱼冻干 50g","零食",1850,16,"袋","fish"),
    ("P004","鸡肉猫条","零食",650,25,"支","food"),
    ("P005","羽毛逗猫棒","玩具",1500,2,"支","toy"),
    ("P006","豆腐猫砂 6L","日用",2800,9,"袋","bag"),
    ("S001","小型犬洗护 ≤5kg","洗护",5800,None,"次","bath"),
    ("S002","中型犬洗护 5–15kg","洗护",8800,None,"次","dog"),
    ("S003","短毛猫基础洗护","洗护",9800,None,"次","cat"),
    ("S004","修剪指甲","护理",1200,None,"次","care"),
]
SQL = """
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS items(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price>0), stock INTEGER CHECK(stock>=0),
 kind TEXT NOT NULL, unit TEXT NOT NULL, icon TEXT NOT NULL,
 active INTEGER NOT NULL, version INTEGER NOT NULL, startVersion INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(
 code TEXT PRIMARY KEY, rid TEXT UNIQUE NOT NULL, payload TEXT NOT NULL,
 expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sales(
 id TEXT PRIMARY KEY, rid TEXT UNIQUE NOT NULL, payload TEXT NOT NULL,
 created TEXT NOT NULL, lines TEXT NOT NULL, total INTEGER NOT NULL,
 cash INTEGER NOT NULL, role TEXT NOT NULL, refundTime TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS sold_at ON sales(created);
CREATE INDEX IF NOT EXISTS returned_at ON sales(refundTime);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, role TEXT, csrf TEXT, expires INTEGER);
"""
class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status

def require(condition, msg="请求格式不正确", status=400):
    if not condition:
        raise Problem(msg, status)

def fields(obj, keys):
    require(type(obj) is dict and set(obj) == set(keys.split()), "请求字段不完整或有额外内容")

def text(value, maximum):
    require(isinstance(value,str) and 0 < len(value.strip()) <= maximum
            and all(c.isprintable() for c in value), "文字为空、过长或格式错误")
    return value.strip()

def number(n, minimum=0, maximum=999999):
    require(type(n) is int and minimum <= n <= maximum, "金额、数量或版本不正确")
    return n

def stamp():
    return datetime.now(ZONE).strftime("%Y-%m-%d %H:%M:%S")

def blob(v):
    return json.dumps(v, separators=(',',':'), sort_keys=True, ensure_ascii=False)

def connect(path):
    db = sqlite3.connect(path, timeout=7, isolation_level=None)
    db.row_factory=sqlite3.Row
    return db

def initialize(path):
    db=connect(path)
    try:
        db.executescript(SQL)
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM settings WHERE k='seed'").fetchone():
            db.executemany("INSERT INTO items VALUES(?,?,?,?,?,?,?,?,1,1,1)",
                           [(i,n,c,p,s,"goods" if s is not None else "service",u,a)
                            for i,n,c,p,s,u,a in SAMPLE])
            db.execute("INSERT INTO settings VALUES('seed','1')")
        db.commit()
    finally:
        db.close()

def catalog(db, admin=False):
    rows=db.execute("SELECT * FROM items "+("" if admin else "WHERE active=1 ")+"ORDER BY id")
    out=[]
    for r in rows:
        row=dict(r)
        row.pop("startVersion")
        if admin:
            row["active"]=bool(row["active"])
        else:
            row.pop("active")
        out.append(row)
    return out

def save_item(db,x):
    fields(x,"id name category price stock kind unit icon version active")
    i=text(x["id"],32)
    require(re.fullmatch("[A-Za-z0-9_-]+",i),"货号只能使用字母、数字、下划线和短横线")
    name,category,unit=text(x["name"],32),text(x["category"],12),text(x["unit"],6)
    price=number(x["price"],1,9999999)
    kind,icon=x["kind"],x["icon"]
    require(kind in ("goods","service") and icon in ("cat","dog","food","bath","toy","care","fish","bag")
            and type(x["active"]) is bool, "请检查类型、图标和上下架状态")
    version=number(x["version"],0,2147483647)
    stock=x["stock"]
    if kind=="service":
        require(stock is None,"服务不计实物库存")
    else:
        number(stock)
    prev=db.execute("SELECT * FROM items WHERE id=?", (i,)).fetchone()
    require((not prev and version==0) or (prev and version==prev["version"] and kind==prev["kind"]),
            "货号重复、类型变更或商品已更新，请刷新",409)
    db.execute("INSERT OR REPLACE INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?)",
               (i,name,category,price,stock,kind,unit,icon,x["active"],version+1,version+1))
    return {"ok":True}

def price_lines(db,items):
    require(type(items) is list and 1<=len(items)<=20,"请选择 1 至 20 种商品或服务")
    unique,lines,total=set(),[],0
    for x in items:
        fields(x,"id qty price version")
        i=text(x["id"],32)
        require(i not in unique,"同一货号请合并数量")
        unique.add(i)
        qty=number(x["qty"],1,99)
        r=db.execute("SELECT * FROM items WHERE id=? AND active=1",(i,)).fetchone()
        require(r and r["price"]==number(x["price"],1,9999999)
                and r["startVersion"]<=number(x["version"],1,2147483647)<=r["version"],
                "商品价格或资料已变，请刷新后重新确认",409)
        require(r["stock"] is None or r["stock"]>=qty,"库存不足，请刷新后重新选择",409)
        total+=qty*r["price"]
        lines.append(dict(id=i,name=r["name"],qty=qty,price=r["price"],unit=r["unit"]))
    return lines,total

def request_id(data):
    rid=data["requestId"]
    require(isinstance(rid,str) and re.fullmatch("[A-Za-z0-9_-]{16,64}",rid),"请求编号无效")
    return rid

def quote(db,data):
    fields(data,"requestId items")
    rid=request_id(data)
    now=int(time.time())
    db.execute("DELETE FROM quotes WHERE expires<?",(now-86400,))
    r=db.execute("SELECT * FROM quotes WHERE rid=?",(rid,)).fetchone()
    raw=blob(data["items"])
    if r:
        require(r["payload"]==raw,"同一请求编号不能修改内容",409)
        require(not r["used"] and r["expires"]>now,"取单码已使用或过期，请重新生成",409)
        code,expiry=r["code"],r["expires"]
    else:
        require(db.execute("SELECT COUNT(*) FROM quotes WHERE expires>?",(now,)).fetchone()[0]<2000,
                "店铺繁忙，请稍后再试",429)
        for _ in range(20):
            code=str(100000+secrets.randbelow(900000))
            if not db.execute("SELECT 1 FROM quotes WHERE code=?",(code,)).fetchone():
                break
        else:
            raise Problem("取单码暂时不足，请稍后再试",503)
        expiry=now+900
        db.execute("INSERT INTO quotes VALUES(?,?,?,?,0)",(code,rid,raw,expiry))
    _,total=price_lines(db,data["items"])
    return dict(code=code,total=total,expires=expiry)

def lookup(db,code):
    require(isinstance(code,str) and re.fullmatch("[0-9]{6}",code),"请输入六位取单码")
    r=db.execute("SELECT * FROM quotes WHERE code=? AND used=0 AND expires>?",(code,int(time.time()))).fetchone()
    require(r,"取单码无效、已过期或已使用",409)
    items=json.loads(r["payload"])
    _,total=price_lines(db,items)
    return dict(code=code,total=total,expires=r["expires"],items=items)

def order(r):
    return dict(id=r["id"],created=r["created"],role=r["role"],lines=json.loads(r["lines"]),
                total=r["total"],cash=r["cash"],change=r["cash"]-r["total"],
                refunded=bool(r["refundTime"]),refundTime=r["refundTime"])

def sale(db,data,role):
    data.setdefault("code","")
    fields(data,"requestId items cash code")
    rid=request_id(data)
    prev=db.execute("SELECT * FROM sales WHERE rid=?",(rid,)).fetchone()
    raw=blob(data)
    if prev:
        require(prev["payload"]==raw,"请求编号已用于另一笔交易",409)
        return order(prev)
    code=data["code"]
    if code!="":
        expect=lookup(db,code)
        require(blob(expect["items"])==blob(data["items"]),"取单内容已变，请重新取单",409)
        db.execute("UPDATE quotes SET used=1 WHERE code=?",(code,))
    lines,total=price_lines(db,data["items"])
    cash=number(data["cash"],0,99999999999)
    require(cash>=total,"实收现金不足")
    for row in lines:
        db.execute("UPDATE items SET stock=stock-?, version=version+1 WHERE id=? AND kind='goods'",
                   (row["qty"],row["id"]))
    key="P"+secrets.token_hex(7).upper()
    db.execute("INSERT INTO sales(id,rid,payload,created,lines,total,cash,role) VALUES(?,?,?,?,?,?,?,?)",
               (key,rid,raw,stamp(),blob(lines),total,cash,role))
    return order(db.execute("SELECT * FROM sales WHERE id=?",(key,)).fetchone())

def refund(db,x):
    fields(x,"id")
    r=db.execute("SELECT * FROM sales WHERE id=?",(text(x["id"],32),)).fetchone()
    require(r,"查不到原单",404)
    if not r["refundTime"]:
        for row in json.loads(r["lines"]):
            db.execute("UPDATE items SET stock=stock+?,version=version+1 WHERE id=? AND kind='goods'",
                       (row["qty"],row["id"]))
        db.execute("UPDATE sales SET refundTime=? WHERE id=?",(stamp(),r["id"]))
    return {"ok":True}

def summary(db):
    day=stamp()[:10]
    def aggregate(field):
        return db.execute(f"SELECT count(*),coalesce(sum(total),0) FROM sales WHERE {field} BETWEEN ? AND ?",
                          (day+" 00:00:00",day+" 23:59:59")).fetchone()
    n,g=aggregate("created")
    m,b=aggregate("refundTime")
    low=db.execute("SELECT name,stock AS qty FROM items WHERE active=1 AND stock<=3 ORDER BY stock,id LIMIT 20")
    return dict(schema="shop.v1",date=day,sales=n,refunds=m,gross=g,returned=b,cash=g-b,lowStock=list(map(dict,low)))
