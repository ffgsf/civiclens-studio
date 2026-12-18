"""Small read-only bridge. Privileged decisions and writes stay in the civic app."""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt

import analytics
import build_skills
import desk_model
import local_llm
import tools_server

router = APIRouter(prefix="/api/desk")


@router.get("/status")
def status():
    return {"desk": 1, "local": local_llm.available(),
            "skills": list(build_skills.catalog()), "operator": True}


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    goal: str = Field(min_length=1, max_length=260)
    skill: str = Field(default="", max_length=40)
    ready: list[str] = Field(default_factory=list, max_length=4)
    done: list[str] = Field(default_factory=list, max_length=8)


@router.post("/choose")
def choose(body: Selection):
    """The caller provides identifiers only. Instructions come from checked-in files."""
    skills = build_skills.catalog()
    if not body.skill:
        if body.ready or body.done:
            raise HTTPException(422, "请先选择技能")
        labels = {k: v["description"] for k, v in skills.items()}
        labels["clarify"] = "其他、不支持或意思不清的任务，请追问"
        observations = []
    else:
        entry = skills.get(body.skill)
        names = body.ready + body.done
        if (not entry or not body.ready or len(set(names)) != len(names)
                or not set(names) <= set(entry["tools"])):
            raise HTTPException(422, "当前技能没有这些候选步骤")
        labels = {k: entry["tools"][k] for k in body.ready}
        observations = [entry["rule"], *["已完成 "+entry["tools"][k] for k in body.done]]
    return desk_model.choose(body.goal, labels, observations)


class Civic(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: Literal["query_tickets", "search_guides"]
    topic: Literal["light", "tree", "parking", "noise", "water", "trash"]
    street: str = Field(max_length=12)
    days: StrictInt = Field(ge=1, le=30)


@router.post("/civic")
def civic(body: Civic):
    if body.street and body.street not in analytics.STREETS:
        raise HTTPException(422, "无法定位演示街道")
    if body.name == "query_tickets":
        args = {"topic": body.topic, "street": body.street, "days": body.days}
    else:
        args = {"topic": body.topic, "query": analytics.TOPICS[body.topic] + " 转给谁 反馈时限"}
    try:
        return tools_server.call("operator", body.name, **args)
    except Exception as exc:
        raise HTTPException(503, "只读工具暂时不可用，请稍后重试") from exc
