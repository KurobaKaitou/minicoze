# BGE-M3 CPU 服务。构建一次长期用；模型权重走挂载卷，重建镜像不用重下。
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/data/hf \
    EMB_MODEL=BAAI/bge-m3 \
    EMB_DEVICE=cpu \
    EMB_MAX_LENGTH=1024

# ⚠️ torch 必须从 CPU 专用索引装：默认 PyPI 的 torch 带 CUDA（2.5GB+），CPU 版 ~200MB；
#    而且我们**刻意**把 embedding 放 CPU（GPU 留给 M6 的 MinerU）
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY app.py .

EXPOSE 8090
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8090", "--workers", "1"]