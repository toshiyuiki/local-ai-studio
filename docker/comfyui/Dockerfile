# ComfyUI（CPU 版）
# 公式の Docker イメージがないため、Python イメージに ComfyUI を導入する
FROM python:3.12-slim-bookworm

ARG COMFYUI_VERSION=v0.45.2
# CPU 版 PyTorch の配布元（GPU 版よりも大幅に小さい）
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN git clone --depth 1 --branch ${COMFYUI_VERSION} https://github.com/comfyanonymous/ComfyUI.git

WORKDIR /app/ComfyUI
# 先に CPU 版 PyTorch を入れ、requirements.txt で GPU 版が入らないようにする
RUN pip install torch torchvision torchaudio --index-url ${TORCH_INDEX_URL} \
    && pip install -r requirements.txt

EXPOSE 8188

# --cpu：GPU を使わずに動かす
CMD ["python", "main.py", "--listen", "0.0.0.0", "--port", "8188", "--cpu"]
