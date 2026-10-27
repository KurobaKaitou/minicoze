# MinerU 2.7.6 · CPU 文档解析服务（PDF / 图片 / DOCX → Markdown）
#
# 为什么自己 build：MinerU 官方只提供 Dockerfile（且默认是 vllm GPU 镜像），
# 没有可直接 pull 的镜像。这里走 CPU 路线：
#   - 小模型（版面/OCR/公式/表格）走 ONNX，不依赖 CUDA
#   - 只装 CPU 版 torch，避免白拉 2GB 的 CUDA wheel
#
# 给 minicoze 提供的接口：POST /file_parse（multipart，response_format_zip=false 时
# 直接在 JSON 的 results[*].md_content 里返回 markdown）。健康检查 GET /health。

FROM python:3.11-slim

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONUNBUFFERED=1 \
    # 国内直连 HuggingFace 常不通，模型源默认走 ModelScope（可被 compose 覆盖）
    MINERU_MODEL_SOURCE=modelscope \
    HF_ENDPOINT=https://hf-mirror.com \
    HF_HOME=/data/hf

# opencv / paddle 运行时需要这些系统库；CJK 字体给版面渲染兜底
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        libsm6 \
        libxext6 \
        libxrender1 \
        fonts-noto-cjk \
        curl \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# torch 从 CPU 源取；其余依赖回落阿里源
RUN pip install --no-cache-dir \
        --index-url https://download.pytorch.org/whl/cpu \
        --extra-index-url https://mirrors.aliyun.com/pypi/simple/ \
        "mineru[core]==2.7.6"

EXPOSE 8000

CMD ["mineru-api", "--host", "0.0.0.0", "--port", "8000"]
