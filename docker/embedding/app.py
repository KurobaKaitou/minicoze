from __future__ import annotations

import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MODEL_NAME = os.getenv("EMB_MODEL", "BAAI/bge-m3")
DEVICE = os.getenv("EMB_DEVICE", "cpu")
MAX_LENGTH = int(
    os.getenv("EMB_MAX_LENGTH", "1024")
)  # 我们的切片约 400 token，1024 够且更快
BATCH_SIZE = int(os.getenv("EMB_BATCH_SIZE", "8"))
TORCH_THREADS = int(os.getenv("EMB_TORCH_THREADS", "0"))  # 0 = 用满核

# M6：重排模型（交叉编码器）。和 embedding 共用同一个容器，不引入新中间件。
RERANK_MODEL = os.getenv("RERANK_MODEL", "BAAI/bge-reranker-v2-m3")
RERANK_MAX_LENGTH = int(os.getenv("RERANK_MAX_LENGTH", "192"))
"""192 token ≈ 150 汉字：只判「这段和问题有没有关系」，前 150 字足够。
   实测 5 条 ×390 字：512→4.5s、256→3.8s、192→约 2.8s（CPU 对长度非常敏感）。"""
RERANK_BATCH_SIZE = int(os.getenv("RERANK_BATCH_SIZE", "8"))  # CPU 上逐对推理太慢，必须批

logger = logging.getLogger("uvicorn.error")  # 借 uvicorn 的 logger → 日志直接进 docker logs

_model = None
_load_error: str | None = None
_load_seconds: float | None = None  # 进程启动 → 模型就绪 的耗时
_started_at = time.monotonic()
_lock = threading.Lock()  # 启动预热 / 懒加载 / 并发请求三路共用：保证只加载一份模型

# reranker 独立懒加载：它只服务召回后的 top-N，不必拖慢启动
_reranker = None
_rerank_error: str | None = None
_rerank_seconds: float | None = None


def get_model():
    global _model, _load_error, _load_seconds
    if _model is not None:
        return _model
    with _lock:
        if _model is not None:
            return _model
        if TORCH_THREADS > 0:
            import torch

            torch.set_num_threads(TORCH_THREADS)
        from FlagEmbedding import BGEM3FlagModel

        try:
            _model = BGEM3FlagModel(
                MODEL_NAME,
                devices=DEVICE,
                use_fp16=False,  # ⚠️ CPU 上必须关：fp16 在 CPU 上要么不支持要么更慢
                pooling_method="cls",  # BGE-M3 用 CLS pooling（和 bge-*-v1.5 的 mean 不同）
                cache_dir=os.getenv("HF_HOME"),
            )
        except Exception as exc:  # 下载失败/内存不足：记下来给 /healthz 看
            _load_error = str(exc)
            logger.exception("[embedding] load %s failed", MODEL_NAME)
            raise
        _load_seconds = time.monotonic() - _started_at
        logger.info(
            "[embedding] %s ready in %.1fs (device=%s, max_length=%d)",
            MODEL_NAME,
            _load_seconds,
            DEVICE,
            MAX_LENGTH,
        )
        return _model


def get_reranker():
    """懒加载 reranker：第一次 /rerank 会下载/加载模型（日志可见进度）。"""
    global _reranker, _rerank_error, _rerank_seconds
    if _reranker is not None:
        return _reranker
    with _lock:
        if _reranker is not None:
            return _reranker
        from FlagEmbedding import FlagReranker

        t0 = time.monotonic()
        try:
            _reranker = FlagReranker(
                RERANK_MODEL,
                use_fp16=False,  # CPU 上同样必须关
                cache_dir=os.getenv("HF_HOME"),
            )
        except Exception as exc:
            _rerank_error = str(exc)
            logger.exception("[rerank] load %s failed", RERANK_MODEL)
            raise
        _rerank_seconds = time.monotonic() - t0
        logger.info(
            "[rerank] %s ready in %.1fs (device=%s, max_length=%d)",
            RERANK_MODEL,
            _rerank_seconds,
            DEVICE,
            RERANK_MAX_LENGTH,
        )
        return _reranker


def _warmup() -> None:
    """启动即加载 embedding 模型：首次下载/加载发生在容器启动阶段（日志可见），第一次请求不用干等。

    权重没缓存时会在这里下载（BGE-M3 约 2.3GB，日志里能看到 Fetching 进度条）；
    放在后台线程是为了不阻塞 uvicorn 启动 —— 端口立刻可用，
    `/healthz` 期间返回 `loading`（compose 的 healthcheck 因此要么等 loaded）。
    """
    try:
        get_model()
    except Exception:  # 失败细节已写进 _load_error，这里只保证线程不炸
        pass


@asynccontextmanager
async def lifespan(_: FastAPI):
    threading.Thread(target=_warmup, name="warmup", daemon=True).start()
    yield


app = FastAPI(title="minicoze embedding (bge-m3) + rerank", version="1.1", lifespan=lifespan)


class EmbeddingsRequest(BaseModel):
    input: str | list[str]
    model: str | None = None
    encoding_format: str | None = "float"


class EmbedRequest(BaseModel):
    texts: list[str]
    return_dense: bool = True
    return_sparse: bool = True
    return_colbert: bool = False
    is_query: bool = False  # True -> 走 encode_queries（M5 查询侧）


class RerankRequest(BaseModel):
    query: str
    passages: list[str]
    """normalize=True 走 sigmoid → 0~1，可当「相关性概率」定阈值；False 返回原始 logits"""
    normalize: bool = True
    max_length: int | None = None


@app.get("/healthz")
def healthz() -> dict[str, Any]:
    ready = _model is not None
    return {
        "status": "ok" if ready else ("error" if _load_error else "loading"),
        "model": MODEL_NAME,
        "device": DEVICE,
        "max_length": MAX_LENGTH,
        "dim": 1024,
        "loaded": ready,
        "load_seconds": _load_seconds,
        "load_error": _load_error,
        "rerank_model": RERANK_MODEL,
        "rerank_loaded": _reranker is not None,
        "rerank_load_seconds": _rerank_seconds,
        "rerank_error": _rerank_error,
    }


@app.post("/v1/embeddings")
def embeddings(req: EmbeddingsRequest) -> dict[str, Any]:
    texts = [req.input] if isinstance(req.input, str) else list(req.input)
    if not texts:
        raise HTTPException(status_code=400, detail="input is empty")
    model = get_model()
    out = model.encode_corpus(
        texts,
        batch_size=BATCH_SIZE,
        max_length=MAX_LENGTH,
        return_dense=True,
        return_sparse=False,
        return_colbert_vecs=False,
    )
    dense = out["dense_vecs"]
    data = [
        {"object": "embedding", "index": i, "embedding": [float(x) for x in vec]}
        for i, vec in enumerate(dense)
    ]
    return {
        "object": "list",
        "data": data,
        "model": MODEL_NAME,
        "usage": {"prompt_tokens": 0, "total_tokens": 0},
    }


@app.post("/embed")
def embed(req: EmbedRequest) -> dict[str, Any]:
    """BGE-M3 原生：dense + sparse（M5 三路召回用）"""
    if not req.texts:
        raise HTTPException(status_code=400, detail="texts is empty")
    model = get_model()
    fn = model.encode_queries if req.is_query else model.encode_corpus
    out = fn(
        req.texts,
        batch_size=BATCH_SIZE,
        max_length=MAX_LENGTH,
        return_dense=req.return_dense,
        return_sparse=req.return_sparse,
        return_colbert_vecs=req.return_colbert,
    )
    resp: dict[str, Any] = {}
    if req.return_dense and out.get("dense_vecs") is not None:
        resp["dense"] = [[float(x) for x in vec] for vec in out["dense_vecs"]]
    if req.return_sparse and out.get("lexical_weights") is not None:
        # token_id 是字符串；转成 int —— Milvus 的 sparse 维度下标要求整数
        resp["sparse"] = [
            {int(k): float(v) for k, v in d.items()} for d in out["lexical_weights"]
        ]
    return resp


@app.post("/rerank")
def rerank(req: RerankRequest) -> dict[str, Any]:
    """query × passage 交叉编码打分（M6）。

    与双塔 cosine 不同，它是「query 和这段文字一起进模型」，所以分数可以直接
    当相关性用：0.5 以下基本无关、0.7 以上基本相关（用 normalize=True 时）。
    """
    query = req.query.strip()
    passages = [p for p in req.passages if p is not None]
    if not query or not passages:
        raise HTTPException(status_code=400, detail="query / passages is empty")
    model = get_reranker()
    pairs = [[query, p] for p in passages]
    max_length = req.max_length or RERANK_MAX_LENGTH
    t0 = time.monotonic()
    scores = model.compute_score(
        pairs,
        normalize=req.normalize,
        max_length=max_length,
        batch_size=RERANK_BATCH_SIZE,
    )
    cost_ms = int((time.monotonic() - t0) * 1000)
    # 单个 pair 时 FlagEmbedding 返回 float，统一成 list
    if isinstance(scores, (int, float)):
        scores = [scores]
    return {
        "scores": [float(s) for s in scores],
        "cost_ms": cost_ms,
        "model": RERANK_MODEL,
        "normalize": req.normalize,
    }
