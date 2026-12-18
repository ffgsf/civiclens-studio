"""Bounded offline selection. The caller owns the allowlist and executes tools."""

import re

import local_llm


def _line(text: str, limit: int) -> str:
    line = " ".join(text.split())[:limit]
    return line.replace("<|", "〈|").replace("|>", "|〉")


def choose(goal: str, options: dict[str, str], observations: list[str]) -> dict:
    """Choose one action from server-provided descriptions, without executing it."""
    def failed(reason: str, ms: int = 0) -> dict:
        return dict(ok=False, choice="", model=local_llm._MODEL, ms=ms, reason=reason)

    if not isinstance(goal, str) or not goal.strip():
        return failed("请先说明任务目标")
    if not isinstance(options, dict) or not 1 <= len(options) <= 14:
        return failed("候选数量必须在 1 到 14 项之间")
    if not isinstance(observations, list) or not all(isinstance(v, str) for v in observations):
        return failed("进展记录格式无效")
    menu = list(options.items())
    if any(not isinstance(k, str) or not re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", k)
           or not isinstance(v, str) or not v.strip() for k, v in menu):
        return failed("候选标识或说明无效")

    # Keep the context small for the 2048-token local worker. No raw tool result
    # is needed here, just the server's short summaries of completed actions.
    payload = {
        "question": _line(goal, 260),
        "actions": [_line(v, 60) for _, v in menu],
        # The API puts the selected skill's rule first. Keep that instruction
        # whole and give the three most recent observations the remaining slots.
        "observations": ([_line(observations[0], 250)] +
                         [_line(v, 40) for v in observations[1:][-3:]]) if observations else [],
    }
    # A worked example per permitted skill makes it easier for a small model
    # to bind descriptions to numeric IDs. Examples can never extend the menu.
    if "clarify" in options and not observations:
        from build_skills import catalog
        skills = {**catalog(), "clarify": {"title": "其他追问", "example": "帮我吧"}}
        if options.keys() <= skills.keys():
            payload["actions"] = [_line(f"{skills[k]['title']}：{v}", 60) for k, v in menu]
            payload["examples"] = [_line(skills[k]["example"], 50) for k, _ in menu]
    result = local_llm._request(payload)
    ms = result["ms"]
    if not result["ok"]:
        return failed(result["reason"].split("，")[0] or "本机模型未能选择", ms)
    # Check membership again at the parent/worker boundary, before indexing.
    for number, (key, _) in enumerate(menu, 1):
        if result["text"] == str(number):
            return dict(ok=True, choice=key, model=result["model"], ms=ms, reason="本地模型从候选中选择")
    return failed("本机模型返回了无效编号", ms)
