"""Opt-in, one-turn DeepSeek planner. Only fixed vocabulary goes over the wire."""
from __future__ import annotations

import http.client
import json
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from time import perf_counter

MODEL = "deepseek-flash"
FUNCTION = "select_read_plan"
TOPICS = ("noise", "trash", "light", "parking", "water", "tree")
ACTIONS = ("stats", "guide", "both", "clarify")
MAX_CALLS, MAX_OUTPUT = 200, 96
# Integer nanoyuan. At peak price, 1 million tokens cost 0.04 / 2 / 8 CNY.
UNIT, RESERVE = 1_000_000_000, 10_000_000
ERRORS = {
    "": "", "pending": "请求待结算，已预留费用",
    "config": "未配置可用的 DeepSeek 密钥，使用本地流程",
    "budget": "本地预算不足以预留 0.01 元，已停止调用",
    "limit": "已达本地累计调用次数上限",
    "ledger": "本地预算账本不可用，已停止调用",
    "input": "问题不适合云端处理，使用本地流程",
    "401": "DeepSeek 鉴权失败，请检查服务端密钥",
    "402": "DeepSeek 余额不足，请到官方控制台核对余额",
    "429": "DeepSeek 当前限流，使用本地流程",
    "http": "DeepSeek 请求未成功，使用本地流程",
    "network": "DeepSeek 超时或连接中断，使用本地流程",
    "invalid": "模型输出未通过校验，使用本地流程",
    "unclear": "模型建议先澄清问题",
    "usage": "用量不完整，保留本次预留费用",
    "overrun": "本次估算超过预留，请核实价格与用量",
}

# Emit constants, never regex captures, raw input, location, documents or history.
SCENE = (
    "噪声 噪音 施工 扰民 工地 电钻 吵得 太吵 打桩 浇筑 混凝土 钻孔 盖楼 在建 "
    "垃圾 废品 清运 果皮箱 堆物 脏乱 烂菜 塑料袋 废物 环卫车 没人收 发臭 "
    "路灯 街灯 灯不亮 照明 灯杆 灯坏 灯光 排灯 灯都灭 一闪一闪 "
    "违停 乱停 停车 车辆占道 堵车道 乱放车 车挡 车堵 车横 车停 车占 "
    "积水 排水 水淹 水洼 下水道 雨水 淹水 暴雨 蹚 汪洋 全是水 "
    "树枝 绿化 树木 树冠 行道树 树杈 修剪 树叶 草坪 枝条 灌木 枝叶"
).split()
CONTEXT = (
    "夜间 晚上 半夜 凌晨 马路 路口 井盖 人行道 斑马线 行人 不走 遮住 "
    "上期 对比 统计 多少件 有多少 多了 变化 逾期 办结 排名 几件 趋势 "
    "转给 谁 反馈 负责 几小时 多久 规定 处理 流程 材料 照片 哪组 小组 指引 核查单 工单"
).split()
PRIVATE = re.compile(
    r"\d{5}|@|https?://|sk-|身份证|明细名单|手机|联系方式|个人信息|电话|姓名|住址|邮箱|微信|密码|密钥|车牌",
    re.I,
)


def _payload(question: str) -> bytes | None:
    if not isinstance(question, str) or not 1 <= len(question) <= 512:
        return None
    q = re.sub(r"\s+", "", question)
    scene = [word for word in SCENE if word in q]
    cues = scene + [word for word in CONTEXT if word in q]
    if not scene or len(cues) > 24 or PRIVATE.search(q):
        return None
    schema = {
        "type": "object", "additionalProperties": False, "required": ["topic", "tool"],
        "properties": {"topic": {"type": "string", "enum": [*TOPICS, ""]},
                       "tool": {"type": "string", "enum": list(ACTIONS)}},
    }
    payload = {
        "model": MODEL, "thinking": {"type": "disabled"}, "max_tokens": MAX_OUTPUT,
        "stream": False, "temperature": 0,
        "messages": [
            {"role": "system", "content": (
                "按无序线索选择一个只读方案。noise夜间施工噪声，trash垃圾堆积，light路灯故障，"
                "parking车辆违停，water路面积水，tree绿化养护。stats查统计，guide查办理指引，"
                "both两项都查。主题不清、冲突或超出范围时用clarify且topic为空字符串。")},
            {"role": "user", "content": " ".join(cues)},
        ],
        "tools": [{"type": "function", "function": {"name": FUNCTION, "parameters": schema}}],
        "tool_choice": {"type": "function", "function": {"name": FUNCTION}},
    }
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    return body if len(body) <= 3072 else None


def _path() -> Path:
    return Path(os.environ.get("CIVIC_RUNTIME") or Path(__file__).parent / "runtime") / "deepseek.sqlite3"


def _budget() -> int:
    raw = os.environ.get("DEEPSEEK_BUDGET_CNY", "0.50").strip()
    if not re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,2})?", raw):
        return 0
    whole, _, cents = raw.partition(".")
    return int(whole) * UNIT + int(cents.ljust(2, "0")) * RESERVE


def _totals(db):
    return db.execute("SELECT COUNT(*), COALESCE(SUM(cost),0) FROM requests").fetchone()


def _limit(calls, spent):
    if calls >= MAX_CALLS:
        return "limit"
    return "budget" if spent + RESERVE > _budget() else ""


def status() -> dict:
    """No network, key file reads, or database writes."""
    key_file = os.environ.get("DEEPSEEK_KEY_FILE")
    configured = bool(os.environ.get("DEEPSEEK_API_KEY", "").strip())
    calls = spent = 0
    error = ""
    try:
        configured = configured or bool(key_file and Path(key_file).is_file())
        path = _path().absolute()
        if path.is_file():
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
                calls, spent = _totals(db)
                last = db.execute("SELECT code FROM requests ORDER BY id DESC LIMIT 1").fetchone()
                error = last[0] if last else ""
    except (OSError, sqlite3.Error, ValueError):
        error = "ledger"
    budget = _budget()
    error = error or _limit(calls, spent)
    return dict(configured=configured, model=MODEL, calls=calls, max_calls=MAX_CALLS,
                spent_cny=spent / UNIT, budget_cny=budget / UNIT,
                remaining_cny=max(0, budget - spent) / UNIT,
                last_error=ERRORS.get(error, ERRORS["ledger"]))


def _reserve(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path, timeout=2)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY, cost INTEGER, code TEXT)")
        error = _limit(*_totals(db))
        if error:
            return None, error
        row = db.execute("INSERT INTO requests(cost,code) VALUES (?, 'pending')", (RESERVE,))
        return row.lastrowid, ""


def _key() -> str:
    value = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    filename = os.environ.get("DEEPSEEK_KEY_FILE")
    if not value and filename and Path(filename).is_file():
        with Path(filename).open(encoding="ascii") as stream:
            value = stream.read(513)
        if len(value) > 512:
            return ""
        value = value.strip()
    return value if re.fullmatch(r"[!-~]{1,512}", value) else ""


def _post(body, key, *, timeout=5):
    # A fixed HTTPS target. No proxy discovery, redirects, fallback hosts or retries.
    with closing(http.client.HTTPSConnection("api.deepseek.com", timeout=timeout)) as conn:
        conn.request("POST", "/chat/completions", body, {
            "Content-Type": "application/json", "Authorization": f"Bearer {key}"})
        response = conn.getresponse()
        if response.status != 200:
            return response.status, None
        raw = response.read(32769)
        if len(raw) > 32768:
            raise ValueError("oversized response")
        return 200, json.loads(raw, object_pairs_hook=_unique)


def _unique(fields):
    result = dict(fields)
    if len(result) != len(fields):
        raise ValueError("duplicate field")
    return result


def _charge(usage, *, max_output=MAX_OUTPUT):
    if not isinstance(usage, dict):
        return RESERVE, {}
    p, c = usage.get("prompt_tokens"), usage.get("completion_tokens")
    if not all(type(n) is int and 0 < n <= 2_000_000 for n in (p, c)):
        return RESERVE, {}
    h, m = usage.get("prompt_cache_hit_tokens"), usage.get("prompt_cache_miss_tokens")
    if not (type(h) is int and type(m) is int and min(h, m) >= 0 and h + m == p):
        h, m = 0, p
    cost = 40 * h + 2000 * m + 8000 * c
    if usage.get("total_tokens", p + c) != p + c or c > max_output:
        return max(cost, RESERVE), {}
    return cost, dict(prompt_tokens=p, completion_tokens=c, prompt_cache_hit_tokens=h,
                      prompt_cache_miss_tokens=m, total_tokens=p + c)


def _validate(data):
    choice, = data["choices"]
    message = choice["message"]
    call, = message["tool_calls"]
    fn = call["function"]
    if (choice["finish_reason"] != "tool_calls" or message["role"] != "assistant"
            or call["type"] != "function" or fn["name"] != FUNCTION
            or not isinstance(fn["arguments"], str)):
        raise ValueError("invalid call")
    args = json.loads(fn["arguments"], object_pairs_hook=_unique)
    if not isinstance(args, dict) or set(args) != {"topic", "tool"}:
        raise ValueError("invalid schema")
    topic, tool = args["topic"], args["tool"]
    if (topic, tool) == ("", "clarify"):
        return "", "clarify", "unclear"
    if topic not in TOPICS or tool not in ACTIONS[:3]:
        raise ValueError("invalid selection")
    return topic, tool, ""


def plan(question: str) -> dict:
    """Propose a read plan. Authorization and execution belong to workflow.py."""
    start = perf_counter()
    usage = {}

    def result(code, topic="", tool="clarify"):
        return dict(ok=not code, topic=topic, tool=tool, reason=ERRORS[code] or "只读方案已通过校验",
                    model=MODEL, ms=round((perf_counter() - start) * 1000), usage=usage)

    body = _payload(question)
    if not body:
        return result("input")
    try:
        key = _key()
    except (OSError, ValueError):
        key = ""
    if not key:
        return result("config")
    path = _path()
    try:
        row, error = _reserve(path)
    except (OSError, ValueError, sqlite3.Error):
        return result("ledger")
    if error:
        return result(error)

    topic, tool, cost = "", "clarify", RESERVE
    try:
        code, data = _post(body, key)
        if code in (401, 402, 429):
            error, cost = str(code), 0
        elif code != 200:
            error = "http"
        elif not isinstance(data, dict) or data.get("model") != MODEL:
            error = "invalid"
        else:
            cost, usage = _charge(data.get("usage"))
            if cost > RESERVE:
                error = "overrun"
            elif not usage:
                error = "usage"
            else:
                topic, tool, error = _validate(data)
    except (OSError, http.client.HTTPException):
        error = "network"
    except (ValueError, KeyError, TypeError, RecursionError):
        error = "invalid"
    usage.update(cost_cny=cost / UNIT, reserved=not usage and cost == RESERVE)
    try:
        with closing(sqlite3.connect(path, timeout=2)) as db, db:
            db.execute("UPDATE requests SET cost=?, code=? WHERE id=?", (cost, error, row))
    except (OSError, ValueError, sqlite3.Error):
        return result("ledger")
    return result(error, topic, tool)
