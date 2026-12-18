"""Loopback-only local application. All paths work without Internet access."""
import asyncio
import json
import logging
from pathlib import Path
from time import perf_counter
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

import analytics
import desk_api
import deepseek_agent
import kb
import workflow as flow

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
Role = Literal["operator","supervisor"]
app = FastAPI(title="澄见 CivicLens", docs_url=None, redoc_url=None)
app.include_router(desk_api.router)
app.mount("/ui",StaticFiles(directory=WEB),name="ui")
logger = logging.getLogger("civic")


@app.middleware("http")
async def local_only(request: Request, call_next):
    host = request.headers.get("host","")
    if host.split(":")[0] not in ("localhost","127.0.0.1","testserver"):
        return JSONResponse({"detail":"仅供本机使用"},403)
    if request.method != "GET" and request.headers.get("origin") not in (None, "http://"+host):
        return JSONResponse({"detail":"请从本机页面提交"},403)
    r = await call_next(request)
    r.headers["Cache-Control"] = "no-store"
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Content-Security-Policy"] = ("default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
                                            "connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com; "
                                            "object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    return r


@app.get("/")
@app.get("/index.html")
def home():
    return FileResponse(WEB/"home.html")


@app.get("/civic.html")
def civic():
    return FileResponse(WEB/"index.html")


@app.get("/api/health")
def health():
    return {"app":"CivicLens","model":flow.model_ready(),"sample":flow.DEMO}


@app.get("/api/workbench")
def workbench_status():
    return deepseek_agent.status()


@app.post("/api/workbench")
async def request_writing(request: Request):
    """Read only a bounded text request. Never log, echo or checkpoint source notes."""
    import ai_workbench
    if request.headers.get("content-type","").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415,"请提交 JSON")
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > 24000:
            raise HTTPException(413,"内容超长，请分段处理")
        body.extend(part)
    try:
        data = json.loads(body, object_pairs_hook=deepseek_agent._unique)
    except (ValueError, RecursionError):
        data = None
    if (not isinstance(data,dict) or set(data) != {"mode","text","consent"}
            or data.get("consent") is not True or not isinstance(data.get("mode"),str)
            or data["mode"] not in ai_workbench.PROMPTS or not isinstance(data.get("text"),str)
            or len(data["text"]) > ai_workbench.MAX_INPUT or not data["text"].strip()):
        raise HTTPException(422,"请检查任务、正文长度，并同意本次发送。")
    try:
        return await asyncio.to_thread(ai_workbench.generate,data["mode"],data["text"])
    except Exception:
        return JSONResponse({"detail":"生成未完成，请核对本地账本后再试。"},503)


@app.get("/api/info")
def info(role: Role):
    return {**health(),"cloud":deepseek_agent.status(),"engine":kb.engine_name(),"topics":analytics.TOPICS,"streets":analytics.STREETS,
            "size":analytics.stats()["size"],"date":kb.SNAPSHOT, "count":len(kb.catalog(role))}


class ResumeContext(BaseModel):
    """Only accept non-authoritative filters when replaying portable archives."""
    topic: Literal["","noise","trash","water","tree","parking","light"] = ""
    street: str = Field(default="",max_length=16)
    days: int = Field(default=7,ge=1,le=30)
    pending: bool = False
    stats: bool = False

    @field_validator("street")
    @classmethod
    def valid_street(cls,value):
        if value and value not in analytics.STREETS:
            raise ValueError("无效的街道")
        return value


class Query(BaseModel):
    role: Role
    question: str = Field(min_length=1,max_length=320)
    parent: str | None = None
    resume_context: ResumeContext | None = None
    simulate: bool = False
    llm: bool = False
    policy: Literal["auto","all","deepseek"] = "auto"

    @field_validator("question")
    @classmethod
    def valid(cls,v):
        if not v.strip():
            raise ValueError("请输入问题")
        return v.strip()


class Decision(BaseModel):
    role: Role
    accept: bool = Field(strict=True)


@app.post("/api/run")
async def execute(q: Query):
    """Push tool results as SSE, then one immutable snapshot including the run ID."""
    queue = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def publish(event):
        loop.call_soon_threadsafe(queue.put_nowait, ("step",event))

    async def worker():
        try:
            result = await asyncio.to_thread(flow.run, **q.model_dump(), emit=publish)
            await queue.put(("complete",result))
        except ValueError as exc:
            await queue.put(("failure",str(exc)))
        except Exception:
            logger.exception("task failed")
            await queue.put(("failure","任务暂时不可用，请重试或查看运行日志。"))

    async def stream():
        task = asyncio.create_task(worker())
        while True:
            kind,value = await queue.get()
            yield f"event: {kind}\ndata: {json.dumps(value,ensure_ascii=False)}\n\n"
            if kind != "step":
                break
        await task
    return StreamingResponse(stream(),media_type="text/event-stream")


@app.get("/api/history")
def history(role: Role):
    return flow.listing(role)


@app.get("/api/orders")
def orders(role: Role):
    return flow.listing(role,True)


@app.get("/api/task/{rid}")
def snapshot(rid: str,role: Role):
    task = flow.read_run(rid,role)
    if not task:
        raise HTTPException(404, "找不到当前角色的任务")
    return task


@app.post("/api/task/{rid}/decision")
def approve(rid: str, decision: Decision):
    try:
        return flow.decide(rid, decision.role, decision.accept)
    except ValueError as exc:
        raise HTTPException(409,str(exc))


@app.post("/api/task/{rid}/summary")
def summarize(rid: str,role: Role):
    task = snapshot(rid,role)
    if not task.get("stats") or task["status"] not in ("done","pending","cancelled","approved"):
        raise HTTPException(400, "需先完成统计")
    if not flow.model_ready():
        raise HTTPException(503,"本机未配置生成模型，保留原始统计。")
    import local_llm
    st = task["stats"]
    facts = task["answer"].split("。")[0]+"。"
    ref = next((d for d in task["docs"] if d["kind"]=="route"),None)
    if ref:
        route = kb.ROUTES[ref["topic"]]
        facts += f"建议转{route['team']}，{route['hours']} 个自然小时内首次反馈。"
    else:
        facts += f"本期已办结 {st['closed']} 件，未结逾期 {st['overdue']} 件。"
    return local_llm.generate(task["question"],facts)


@app.get("/api/knowledge")
def documents(role: Role, q: str = "", baseline: bool = False):
    return kb.search(q,role,limit=6,baseline=baseline) if q.strip() else kb.catalog(role)


@app.get("/api/evaluate")
def evaluate():
    t = perf_counter()
    results = kb.evaluate()
    results["ms"] = round((perf_counter()-t)*1000,1)
    return results


app.mount("/", StaticFiles(directory=WEB, html=True), name="portfolio")
