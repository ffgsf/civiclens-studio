"""Versioned Markdown corpus, role-scoped retrieval, and reproducible offline evaluation."""
from __future__ import annotations

import json
import math
import os
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path

SNAPSHOT = "2026-12-16"
ROOT = Path(__file__).resolve().parent
CORPUS = ROOT / "knowledge"
MODEL_DIR = Path(os.getenv("CIVIC_KB_DIR", ROOT / "runtime" / "kbmodels"))
ROLES = {"operator": {"operator"}, "supervisor": {"operator", "supervisor"}}


def _current(role: str, on_date: str):
    """Filter document metadata first. All replacements use the same ACL."""
    chosen = {}
    allowed = ROLES.get(role, set())
    for meta in json.loads((CORPUS / "manifest.json").read_text(encoding="utf-8")):
        if meta["scope"] not in allowed or meta["date"] > on_date:
            continue
        key = meta["key"]
        if key not in chosen or meta["date"] > chosen[key]["date"]:
            chosen[key] = meta
    return list(chosen.values())


def _catalog(role: str, on_date: str):
    chunks = []
    for meta in _current(role, on_date):
        source = (CORPUS / meta["file"]).read_text(encoding="utf-8")
        heading, *parts = re.split(r"(?m)^## +", source.strip())
        title = heading.splitlines()[0].removeprefix("# ")
        for part in parts:
            header, text = part.split("\n", 1)
            doc_id, section = header.removeprefix("[").split("] ", 1)
            topic = "common" if meta["key"] == "metric" else doc_id.split("-")[0]
            chunks.append(dict(id=doc_id, title=title, section=section.strip(),
                               text=text.strip(), version=meta["version"], date=meta["date"],
                               topic=topic, kind=meta["key"], scope=meta["scope"],
                               source=meta["file"], score=0.0))
    return tuple(chunks)


def catalog(role: str) -> list[dict]:
    return [row.copy() for row in _catalog(role, SNAPSHOT)]


def lookup(doc_id: str, role: str = "operator") -> dict | None:
    return next((d for d in catalog(role) if d["id"] == doc_id), None)


def _routes():
    # Keep routing and document citations on the same policy version.
    routes = {}
    for doc in catalog("operator"):
        if doc["kind"] == "route":
            m = re.search(r"由(.+?)负责，受理后 (\d+) 个自然小时内首次反馈", doc["text"])
            if not m:
                raise ValueError(f"无法解析流转指引 {doc['id']}")
            routes[doc["topic"]] = {"team": m[1], "hours": int(m[2])}
    return routes


ROUTES = _routes()

# Domain normalization, independent of the evaluation labels.
ALIASES = {
    "noise": "噪声 噪音 施工 工地 打桩 钻孔 浇筑 电钻 太吵",
    "trash": "垃圾 废弃物 清运 满溢 环卫 果皮箱 堆物",
    "light": "路灯 街灯 照明 灯杆 熄灯 灯不亮 频闪 灯坏",
    "parking": "违停 乱停 占道 停车 车堵 车挡 通道占用",
    "water": "积水 退水 排水 雨水口 内涝 水淹 下水道 水洼",
    "tree": "绿化 绿篱 树木 树冠 树枝 枝叶 行道树 修剪 树杈 草坪",
}
ACTION = re.compile(r"派给|派往|转给|谁管|哪个组|哪一组|哪组|谁负责|反馈|响应|时限|多久|处理|处置|建议|派单|流转|生成|建单|草稿|几个小时")
PROOF = re.compile(r"拍照|拍摄|照片|材料|凭证|补充|录音|登记|采集|记录什么|记录哪些|缺少|定位|信息|必填|要素|灯杆号|车牌|需提供|证据|测量|水深")
REVIEW = re.compile(r"督办|复核|升级|内部|主管|催办|复查")
METRIC = re.compile(r"口径|环比|增长率|办结率|逾期|分母|统计窗口|上期|对比期|排名|排行|快照|受理日|统计范围|统计周期")


def _intent(query):
    if REVIEW.search(query) and not re.search(r"生成|草稿|建单|创建|派单|建议|派给", query):
        return "escalation"
    if PROOF.search(query):
        return "evidence"
    if METRIC.search(query) and not ACTION.search(query):
        return "metric"
    return "route"


def _terms(text):
    # Character bigrams work for Chinese without a tokenizer dependency.
    words = re.findall(r"[\u4e00-\u9fff]+|[a-z0-9]+", text.lower())
    return [word[i:i+2] for word in words for i in range(max(1, len(word)-1))]


@lru_cache(maxsize=128)
def _index(texts: tuple[str, ...]):
    rows = [Counter(_terms(t)) for t in texts]
    counts = Counter(term for row in rows for term in row)
    avg_len = sum(row.total() for row in rows) / len(rows)
    idf = {term: math.log(1 + (len(rows)-n+.5)/(n+.5)) for term, n in counts.items()}
    return rows, avg_len, idf


def _bm25(query, texts):
    rows, avg_len, idf = _index(texts)
    terms = set(_terms(query))
    scores = []
    for row in rows:
        k = 1.2 * (0.25 + 0.75 * row.total()/avg_len)
        scores.append(sum(idf[t] * row[t] * 2.2 / (row[t]+k) for t in sorted(terms) if t in row))
    return scores


class _Encoder:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.np = np
        self.tokenizer = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(MODEL_DIR / "model_quantized.onnx"), opts,
                                            providers=["CPUExecutionProvider"])

    @lru_cache(maxsize=256)
    def embed(self, text: str):
        # Single-item inference avoids dynamic quantization changing with batch composition.
        np = self.np
        ids = np.asarray([self.tokenizer.encode(text).ids], dtype=np.int64)
        hidden, = self.session.run(["last_hidden_state"], {
            "input_ids": ids, "attention_mask": np.ones_like(ids),
            "token_type_ids": np.zeros_like(ids),
        })
        vec = hidden[0, 0]
        return vec / max(float(np.linalg.norm(vec)), 1e-12)


@lru_cache(maxsize=1)
def _encoder():
    if os.getenv("CIVIC_NO_BGE") == "1" or not (MODEL_DIR / "model_quantized.onnx").is_file():
        return None
    try:
        return _Encoder()
    except Exception as exc:
        import logging
        logging.getLogger(__name__).warning("无法加载本地 BGE，改用词法检索与规则重排。%s", type(exc).__name__)
        return None


def engine_name() -> str:
    return "BM25 + BGE-small-zh + 规则重排" if _encoder() else "BM25 + 领域别名与规则重排"


def _ranks(scores, threshold=0.0):
    indexes = sorted(range(len(scores)), key=lambda i: -scores[i])
    return {i: pos for pos, i in enumerate(indexes, 1) if scores[i] > threshold and pos <= 10}


def search(query: str, role: str, topic: str = "", limit: int = 3, baseline: bool = False) -> list[dict]:
    """Return matching passages. Topic restricts the search scope, never the caller's ACL."""
    q = query.strip()[:500]
    if not q or role not in ROLES or limit <= 0:
        return []
    kind = _intent(q)
    if kind == "escalation" and role != "supervisor":
        return []
    docs = [d for d in catalog(role) if not topic or d["topic"] == topic]
    if not docs:
        return []
    texts = tuple(d["section"] + "。" + d["text"] for d in docs)
    sparse = _bm25(q, texts)
    lex_ranks = _ranks(sparse)
    if baseline:
        return [dict(docs[i], score=round(sparse[i], 4)) for i in list(lex_ranks)[:limit]]

    tags = {key for key, synonyms in ALIASES.items() if any(x in q for x in synonyms.split())}
    if topic and topic != "common" and tags and topic not in tags:
        return []
    if topic == "common":
        kind = "metric"
    elif topic and kind == "metric":
        kind = "route"  # Topic-scoped requests are about that service; metrics have a separate scope.
    encoder = _encoder()
    dense = [0.0] * len(docs)
    if encoder:
        vector = encoder.embed("为这个句子生成表示以用于检索相关文章：" + q)
        dense = [float(encoder.embed(t) @ vector) for t in texts]
    vec_ranks = _ranks(dense)
    # No automatic top match for a question with insufficient thematic support.
    if not tags and kind != "metric":
        directed = ACTION.search(q) or PROOF.search(q) or REVIEW.search(q)
        # Agreeing retrieval channels can retain a match below the high-confidence cutoff.
        consensus = (lex_ranks and vec_ranks and next(iter(lex_ranks)) == next(iter(vec_ranks))
                     and max(dense) >= 0.55 and max(sparse) >= 4.0)
        lexical_only = not encoder and max(sparse) >= 5.0
        if not (topic and directed or consensus or lexical_only) and max(dense) < 0.60:
            return []
    if kind == "metric" and not METRIC.search(q) and not any(sparse):
        return []

    # RRF plus metadata affinity. The third candidate channel is the normalized topic
    # posting list, so an alias can recover a passage missed by both top-ten lists.
    active = {topic} if topic else tags
    candidates = set(lex_ranks) | set(vec_ranks)
    candidates.update(i for i, d in enumerate(docs)
                      if d["topic"] in active or (kind == "metric" and d["kind"] == "metric"))
    hits = []
    for i in sorted(candidates):
        d = docs[i]
        if active and d["topic"] not in active and kind != "metric":
            continue
        if kind == "metric" and d["kind"] != "metric":
            continue
        rrf = sum(11.0 / (10 + r[i]) for r in (lex_ranks, vec_ranks) if i in r)
        rrf /= 2 if encoder else 1
        score = .36 * rrf + .47 * (d["kind"] == kind) + .07 * (d["topic"] in active)
        if encoder:
            score += .10 * max(0.0, dense[i])
        if score > 0:
            hits.append(dict(d, score=round(score, 4), bm25=round(sparse[i], 4),
                             cosine=round(dense[i], 4) if encoder else None, rrf=round(rrf, 4)))
    return sorted(hits, key=lambda hit: (-hit["score"], hit["id"]))[:limit]


def evaluate() -> dict:
    """Single relevant passage per question. MRR@3 and Hit@3 score the returned three."""
    cases = []
    labels = json.loads((CORPUS / "questions.json").read_text(encoding="utf-8"))
    for query, role, expected in labels:
        row = dict(query=query, role=role, expected=expected)
        for name in ("baseline", "enhanced"):
            # Neither path receives the relevance label or a supplied topic.
            ids = [hit["id"] for hit in search(query, role, limit=3, baseline=name == "baseline")]
            row[name + "_ids"] = ids
            row[name + "_rank"] = 1 + ids.index(expected) if expected in ids else 0
        cases.append(row)
    result = dict(total=len(cases), engine=engine_name(), cases=cases)
    for name in ("baseline", "enhanced"):
        ranks = [row[name + "_rank"] for row in cases]
        result[name] = dict(mrr=round(sum(1/r for r in ranks if r)/len(ranks), 5),
                            hit3=round(sum(r > 0 for r in ranks)/len(ranks), 5))
    return result


if __name__ == "__main__":
    print(json.dumps(evaluate(), ensure_ascii=False, indent=2))
