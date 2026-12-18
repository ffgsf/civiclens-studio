"""Typed task state, bounded tool calls and human-in-the-loop local dispatch."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import uuid
from contextlib import closing
from datetime import datetime
from pathlib import Path
from time import perf_counter
from typing import TypedDict

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

import analytics as data
import kb
import tools_server

RUNTIME = Path(os.environ.get("CIVIC_RUNTIME") or Path(__file__).parent / "runtime").resolve()
RUNTIME.mkdir(parents=True, exist_ok=True)
DB = RUNTIME / "desk.db"
with closing(sqlite3.connect(DB)) as db:
    db.executescript("""
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, role TEXT NOT NULL, created TEXT, snapshot TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      code TEXT PRIMARY KEY, run_id TEXT UNIQUE, created TEXT, payload TEXT NOT NULL
    );
    """)
_lock = threading.RLock()
_CHECKPOINTS = SqliteSaver(sqlite3.connect(RUNTIME / "checkpoints.db", check_same_thread=False))
ALIASES = {
    "noise": "噪声|噪音|施工|扰民|工地|电钻|吵得|太吵|打桩",
    "trash": "垃圾|废品|清运|果皮箱|堆物|脏乱",
    "light": "路灯|街灯|灯不亮|照明|灯杆|灯坏|灯光",
    "parking": "违停|乱停|停车|车辆占道|堵车道|乱放车|车挡|车堵",
    "water": "积水|排水|水淹|水洼|下水道|雨水|淹水",
    "tree": "树枝|绿化|树木|树冠|行道树|树杈|修剪|树叶|草坪",
}
PERIODS = {"一":1, "二":2, "两":2, "三":3, "四":4, "五":5, "六":6, "七":7,
           "八":8, "九":9, "十":10, "十四":14, "十五":15, "二十":20, "三十":30}
for digit, n in zip("一二三四五六七八九", range(1,10)):
    PERIODS["十"+digit], PERIODS["二十"+digit] = 10+n, 20+n
DEMO = "江湾街道近7天夜间施工噪声投诉比上期多了多少？该转给谁，多久反馈？请拟一张核查单。"


class State(TypedDict, total=False):
    id: str
    question: str
    role: str
    parent: dict
    created: str
    simulate: bool
    llm: bool
    policy: str
    context: dict
    trace: list
    status: str
    answer: str
    stats: dict
    docs: list
    draft: dict
    order: dict
    decision: bool


def now():
    return datetime.now().isoformat(timespec="seconds")


def span(state, t, name, detail, level="ok", **kwargs):
    event = {"name": name, "detail": detail, "state": level,
             "ms": round((perf_counter() - t)*1000, 1)}
    return {"trace": [*state.get("trace", []), event], **kwargs}


def infer(q, parent=None):
    """Parse into a small, testable query language. Do not accept arbitrary SQL."""
    old = parent or {}
    q = re.sub(r"\s+", "", q)
    candidate = [k for k,v in ALIASES.items() if re.search(v, q)]
    streets = [s for s in data.STREETS if s[:2] in q]
    issue = ""
    if len(candidate) > 1 or len(streets) > 1:
        issue = "一次只分析一个主题和一条街道，请分开提问，或用“全市”汇总。"
    all_streets = re.search("所有街道|各个街道|哪[个条些]街道|全部街道|各街道|全市|按街道|分街道|街道排名",q)
    street = streets[0] if streets else ("" if all_streets else old.get("street",""))
    if not streets and re.search(r"[\u4e00-\u9fff]{2}街道", q) and not all_streets:
        issue = "未找到该街道。可选江湾、青禾、星湖、长风或云栖街道。"
    topic = candidate[0] if candidate else ("" if re.search("全部类型|所有类型|所有主题|全部诉件", q) else old.get("topic",""))
    m = re.search(r"([0-9一二两三四五六七八九十]+)(天|周|日)", q)
    days = old.get("days", 7)
    if m:
        raw = m[1]
        days = int(raw) if raw.isdecimal() else PERIODS.get(raw, 0)
        if m[2] == "周":
            days *= 7
    elif re.search("两周|2周", q):
        days = 14
    elif re.search("一周|1周",q):
        days = 7
    elif re.search("一个月|近一月|近1月",q):
        days = 30
    elif "今天" in q:
        days = 1
    if not 1 <= days <= 30 or re.search(r"去年|上月|上个月|本月|本周|上周(?!期)|昨天|同比|季度|[0-9]月[0-9]|[0-9]{4}年", q):
        issue = "当前快照截至 2026 年 12 月 16 日，只能比较近 1 至 30 天与紧邻的等长上期。请换成“近 14 天”等问法。"
        days = 7
    internal = bool(re.search("内部|督办|升级|主管", q))
    metric = bool(re.search("口径|公式|如何计算|怎么算|怎么定义|分母",q))
    evidence = bool(re.search("材料|照片|要素|补充|需提供|证据|采集|记录什么",q))
    create = bool(re.search(r"(拟|开|写|生成|创建|发起|起草|提交|派|建|出|下|转|给).{0,9}(核查单|工单|派单)|请派单|帮我派单|直接派单|请转派|^派单|^转派",q))
    if old.get("pending") and not issue:
        create = True
    if re.search("不要|不用|不必|别派|不派|无需|取消|只查|多少[张个件]?工单|几[张个件]工单", q):
        create = False
    guide = bool(re.search("谁|负责|反馈|转给|转派|转哪|时限|几小时|多久|流程|处理|指引|哪组|规定|依据|派给|怎么办|找哪|怎么派|归哪",q))
    count = bool(re.search("多少件|几个|几件|数量|多少起|趋势|多少单|趋势|增[加长]|同比|环比|上期|统计|变化|办结|逾期|排名|比较|对比|升降|涨|下降|近|最近|总量|有多少|多了|少了|数据|哪.*最多",q) or m)
    wants_stats = (count and not metric) or not (guide or metric or evidence or internal or create)
    if old.get("pending"):
        wants_stats = old.get("stats",wants_stats)
    if re.search("邻居|唱歌|广场舞|鸣笛|宠物|狗叫|KTV|酒吧|楼上|音响|生活噪",q,re.I) and not re.search("工地|施工|打桩|浇筑|钻孔",q):
        issue = "现有噪声指引只覆盖夜间施工，不能据此分派生活噪声。请补充施工线索或转人工核实。"
    if re.search("电梯|楼道|楼梯间|室内|客厅|卧室|走廊|地下车库",q) and re.search("灯|照明|黑|光源|光线|不亮",q) and not re.search("路灯|街灯|灯杆",q):
        issue = "指引只覆盖道路公共照明，楼内照明不适用。请先确认是否为道路设施，暂不转派。"
    if re.search("身份证|明细名单|手机号|联系方式|个人信息|联系电话|投诉人姓名|家庭住址",q):
        issue = "这里只提供合成数据的汇总统计，不能查询个人资料或联系人明细。"
    return dict(topic=topic, street=street, days=days, internal=internal, metric=metric,
                evidence=evidence, create=create, stats=wants_stats, guide=guide or create,
                issue=issue, pending=False, explicit=bool(candidate or streets or count or guide or create or internal or metric or evidence))


def model_ready():
    try:
        import local_llm
        return local_llm.available()
    except Exception:
        return False


def plan(s: State):
    t = perf_counter()
    q = s["question"]
    c = infer(q, s.get("parent"))
    route = "字段匹配"
    # 'all' is for ablation. Normal operation reserves the model for uncertain themes.
    needs_model = s.get("policy") == "all" or (not c["topic"] and not c["metric"] and not
        re.search("所有主题|所有类型|全部类型|全部诉件",q))
    if s.get("llm") and s.get("policy") == "deepseek":
        # Keep explicit scopes, ACL checks and write intent under local control.
        if needs_model and not (c["issue"] or c["internal"] or c["evidence"]):
            import deepseek_agent
            try:
                result = deepseek_agent.plan(q)
                pred, action = result["topic"], result["tool"]
                usage = result.get("usage", {})
                if result["ok"] and pred in data.TOPICS and action in ("stats","guide","both"):
                    c["topic"] = pred
                    c["explicit"] = True
                    c["cloud_action"] = action
                    if action in ("guide","both"):
                        c["guide"] = True
                        if not re.search("近|上期|统计|几个|几件|多少|多少起|对比|趋势|办结|排名|逾期|变化", q):
                            c["stats"] = False
                    if action in ("stats","both"):
                        c["stats"] = True
                    route = "DeepSeek Flash · " + {"stats":"统计","guide":"指引","both":"统计与指引"}[action]
                else:
                    route = result["reason"]
                if "cost_cny" in usage:
                    route += f" · 估算 {usage['cost_cny']:.6f} 元"
            except Exception:
                route = "云端方案不可用，沿用本地规则"
        else:
            route = "本地字段或范围限制 · 未请求云端"
    elif s.get("llm") and not c["issue"] and needs_model and model_ready():
        try:
            import local_llm
            options = {v:k for k,v in data.TOPICS.items()}
            result = local_llm.classify(q, [*options,"其他"])
            pred = options.get(result.get("text",""))
            if result.get("ok") and pred and (not c["topic"] or pred == c["topic"]):
                c["topic"] = pred
                c["explicit"] = True
                route = "本地模型分类 · " + data.TOPICS[pred]
            else:
                route = "分类不确定或冲突，沿用明确字段"
        except Exception:
            route = "分类不可用，回退字段匹配"
    topic,street = c["topic"],c["street"]
    msg = c["issue"]
    if not msg and not topic and not c["metric"] and not c["internal"]:
        rest = re.sub(r"江湾|青禾|云栖|长风|星湖|所有|全部|全市|街道|各个|哪些|哪个|哪条|每个|近|过去|最近|最近期|近期|本期|前期|上期|环比|变化|对比|上一期|增长率|增长|增加|减少|办结率|已办结|办结|逾期|工单|诉件|投诉|案件|数量|受理|多少|排名|情况|统计|趋势|总量|件数|开了|查询|查一查|看看|我想知道|帮我|请|统计|分析|截至|最多|最少|类型|所有|总计|各类|[个问了较比有与中按都和共一二三四五六七八九十两天周日月几起张单件哪是的呢吗下各多小少总数看查分]|[\W0-9]", "", q)
        if rest and not c["create"] and not c["guide"]:
            msg = "未识别到支持的主题，未将问题按全量统计。可查夜间施工噪声、垃圾堆积、路灯故障、车辆违停、路面积水或绿化养护。"
    if not msg and c["internal"] and s["role"] != "supervisor":
        msg = "受理员无权查询内部督办指引。可改查公开流转规则，或切换到主管演示身份后再试。"
    if not msg and not topic and (c["create"] or c["internal"] or c["evidence"] or c["guide"]):
        msg = "请补充诉件类型，例如路灯故障、夜间施工噪声或垃圾堆积。"
        c["pending"] = c["create"]
    if not msg and not topic and not c["metric"] and not re.search("诉件|工单|投诉|办结|逾期|案件|全市|全区|受理|排名|街道|各类",q) and not s.get("parent"):
        msg = "没有匹配到可核验的城市诉件资料。请试试“近7天全市路灯故障有多少件？”"
    if not msg and c["create"] and not street:
        msg = "需要明确核查地点。请补充江湾、青禾、星湖、长风或云栖街道。"
        c["pending"] = True
    if not msg and not c["explicit"] and not re.search("诉件|工单|投诉|全市|各类|受理",q):
        msg = "问题超出了当前指引的范围，请说明要查询的诉件类型或统计指标。"
    if msg:
        return span(s,t,"范围校验",route+" · "+msg,"stop", context=c,answer=msg,status="clarify")
    label = f"{street or '全市'} · {data.TOPICS.get(topic,'全部类型')}"
    return span(s,t,"任务解析",route+" → "+label+(f" · 近 {c['days']} 天" if c["stats"] else " · 指引查询"),
                context=c,status="running")


def retrieve(s: State):
    t = perf_counter()
    c = s["context"]
    topic = c["topic"]
    role = s["role"]
    docs = []
    detail = []
    needs_route = not c["metric"] and c.get("cloud_action") != "stats"
    if topic and (needs_route or c["guide"] or c["internal"] or c["evidence"] or c["create"]):
        query = s["question"]
        if c["create"] or (not c["internal"] and not c["evidence"]):
            query = f"{data.TOPICS[topic]} 派给谁 首次反馈时限"
        try:
            docs = tools_server.call(role,"search_guides",query=query,topic=topic)["hits"]
        except Exception:
            return span(s,t,"检索失败","search_guides 未能返回有效结果","error",status="failed",
                        answer="指引暂时不可用。已暂停流程，没有创建核查单。")
        expected = "escalation" if c["internal"] else "evidence" if c["evidence"] else "route"
        keys = [expected] + (["route"] if c["create"] or c["guide"] else [])
        filtered = {d["kind"]:d for d in docs if d["topic"]==topic}
        docs = []
        for key in dict.fromkeys(keys):
            d = filtered.get(key)
            if not d:
                d = kb.lookup(topic+"-"+key, role)
                if d:
                    detail.append("按主题补检")
            if d:
                docs.append(d)
        if not docs or (c["create"] and not any(d["kind"]=="route" for d in docs)):
            return span(s,t,"证据不足","无适用指引，已暂停","stop",status="clarify",
                        answer="当前范围内缺少有效指引，请转人工核对。")
        detail.insert(0,"MCP · search_guides")
    if c["stats"] or c["metric"]:
        q = s["question"]
        key = ("status" if re.search("办结|逾期",q) else "rank" if "排名" in q else
               "growth" if re.search("比|增长|变化|多了|少了",q) else "window")
        d = kb.lookup("metric-"+key,role)
        if d:
            docs.append(d)
            detail.append("指标手册")
    return span(s,t,"核对指引"," / ".join(detail)+f" · 权限与生效日期过滤后引用 {len(docs)} 段",docs=docs)


def calculate(s: State):
    c = s["context"]
    t = perf_counter()
    log = []
    for attempt in range(2):
        try:
            if s["simulate"] and not attempt:
                raise TimeoutError("simulated")
            result = tools_server.call(s["role"],"query_tickets",topic=c["topic"],street=c["street"],days=c["days"])
            return span({**s,"trace":s["trace"]+log},t,"统计工单",
                        f"MCP · query_tickets → 本期 {result['total']} 件 / 上期 {result['previous']} 件",
                        stats=result)
        except Exception as exc:
            log.append({"name":"统计重试" if not attempt else "统计失败",
                        "detail":("模拟首次超时" if s["simulate"] and not attempt else type(exc).__name__)+
                                 (" · 只读工具重试一次" if not attempt else " · 停止创建"),
                        "state":"warn" if not attempt else "error","ms":round((perf_counter()-t)*1000,1)})
            t = perf_counter()
    return {"status":"failed","trace":s["trace"]+log,"answer":"统计工具未返回结果。已停止，未写入工单。请稍后重试。"}


def synthesize(s: State):
    t = perf_counter()
    c = s["context"]
    st = s.get("stats")
    topic = data.TOPICS.get(c["topic"],"全部类型")
    location = c["street"] or "全市"
    sentences = []
    if st:
        diff = st["total"]-st["previous"]
        movement = ("上期为 0，不计算环比" if st["change"] is None else
                    ("与上期持平" if not diff else f"比上期{'增加' if diff>0 else '减少'} {abs(diff)} 件（{st['change']:+g}%）"))
        sentences.append(f"{location}近 {c['days']} 天受理{topic}诉件 {st['total']} 件，{movement}。")
        if re.search("办结|逾期",s["question"]):
            rate = f"{st['rate']:g}%" if st["total"] else "无可用分母"
            sentences.append(f"已办结 {st['closed']} 件，办结率 {rate}，未结逾期 {st['overdue']} 件。")
        if not c['street'] and st['total'] and re.search("哪|排名|最多",s['question']):
            high = st["ranking"][0]["count"]
            leaders = "、".join(d["name"] for d in st["ranking"] if d["count"] == high)
            sentences.append(f"受理量最高的是{leaders}（{high} 件）。")
    guide = next((d for d in s["docs"] if d["kind"]=="route"),None)
    route = kb.ROUTES.get(c["topic"]) if guide else None
    if route:
        sentences.append(f"建议转{route['team']}，{route['hours']} 个自然小时内首次反馈。")
    for doc in s["docs"]:
        if doc["kind"] in ("escalation","evidence") or c["metric"] and doc["kind"]=="metric":
            sentences.append(doc["text"])
    answer = "".join(sentences) or "未找到足够的匹配依据，请补充诉件类型。"
    draft = {}
    if c["create"] and route:
        draft = {"title":f"{location} · {topic}核查", "street":location, "topic":topic,
                 "team":route["team"], "hours":route["hours"], "reference":guide["id"],
                 "version":guide["version"], "note":answer}
    return span(s,t,"生成核查草稿" if draft else "汇总结果",
                "等待人工确认，尚未写入" if draft else "按工具结果与有效指引整理", answer=answer,
                draft=draft,status="pending" if draft else "done")


def approval(s: State):
    accept = interrupt(s["draft"])
    t = perf_counter()
    if accept is not True:
        return span(s,t,"已取消","未创建核查单","stop",status="cancelled",decision=False)
    # Recheck the exact guide at commit time. Multiple resumes share one run ID.
    d = s["draft"]
    ref = kb.lookup(d["reference"],s["role"])
    if not ref or ref["version"] != d["version"]:
        return span(s,t,"指引已变化","请重新研判","stop",status="failed",answer="依据已变化，请重新查询。")
    order = {**d,"code":"CL-"+s["id"][:8].upper(),"created":now(),"role":s["role"],"run_id":s["id"]}
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("INSERT INTO orders VALUES(?,?,?,?) ON CONFLICT(run_id) DO NOTHING",
                   (order["code"],s["id"],order["created"],json.dumps(order,ensure_ascii=False)))
        order = json.loads(db.execute("SELECT payload FROM orders WHERE run_id=?",(s["id"],)).fetchone()[0])
    return span(s,t,"确认入库","本地核查单 "+order["code"],status="approved",decision=True,order=order)


def build():
    g = StateGraph(State)
    for f in [plan,retrieve,calculate,synthesize,approval]:
        g.add_node(f.__name__, f)
    g.add_edge(START,"plan")
    g.add_conditional_edges("plan", lambda s:"retrieve" if s["status"]=="running" else END)
    g.add_conditional_edges("retrieve",lambda s:END if s["status"]!="running" else ("calculate" if s["context"]["stats"] else "synthesize"))
    g.add_conditional_edges("calculate",lambda s:"synthesize" if s["status"]=="running" else END)
    g.add_conditional_edges("synthesize",lambda s:"approval" if s["status"]=="pending" else END)
    g.add_edge("approval",END)
    return g.compile(checkpointer=_CHECKPOINTS)


GRAPH = build()


def read_run(rid, role):
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute("SELECT snapshot FROM runs WHERE id=? AND role=?",(rid,role)).fetchone()
    return json.loads(row[0]) if row else None


def listing(role,orders=False):
    with closing(sqlite3.connect(DB)) as db:
        if orders:
            return [json.loads(r[0]) for r in db.execute(
                "SELECT payload FROM orders WHERE json_extract(payload,'$.role')=? ORDER BY rowid DESC LIMIT 100",(role,))]
        rows = db.execute("SELECT snapshot FROM runs WHERE role=? ORDER BY rowid DESC LIMIT 60",(role,))
        return [{k:v for k,v in json.loads(r[0]).items() if k in ("id","question","created","status")} for r in rows]


def run(question,role="operator",parent=None,simulate=False,llm=False,emit=None,resume_context=None,policy="auto"):
    old = read_run(parent,role) if parent else None
    if parent and not old:
        raise ValueError("未找到相同角色下的上轮任务")
    rid = uuid.uuid4().hex
    state = dict(id=rid,question=question,role=role,parent=old["context"] if old else (resume_context or {}),
                 created=now(),simulate=simulate,llm=llm,trace=[],policy=policy)
    return _invoke(rid,state,emit)


def _invoke(rid,initial,emit=None):
    cfg = {"configurable":{"thread_id":rid}}
    result = {}
    n = 0
    for values in GRAPH.stream(initial,config=cfg,stream_mode="values"):
        result = {k:v for k,v in values.items() if k in State.__annotations__}
        if emit:
            for event in result.get("trace",[])[n:]:
                emit(event)
            n = len(result.get("trace",[]))
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("INSERT INTO runs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot",
                   (rid,result["role"],result["created"],json.dumps(result,ensure_ascii=False)))
    return result


def decide(rid,role,accept):
    with _lock:
        prior = read_run(rid,role)
        if not prior:
            raise ValueError("任务不存在或角色已变化")
        if prior["status"] in ("approved","cancelled") and prior.get("decision")==accept:
            return prior
        if prior["status"]!="pending":
            raise ValueError("该任务并未等待确认")
        return _invoke(rid,Command(resume=accept))
