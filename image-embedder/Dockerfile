# ローカルAIスタジオ：画像の特徴を作る API（CLIP・DINOv2。CPU 版 PyTorch）
FROM ghcr.io/astral-sh/uv:0.13.8 AS uv

# ComfyUI と同じベース（PyTorch の CPU 版の動作を確かめた組み合わせ）
FROM python:3.12-slim-bookworm

# uv の実行ファイルだけをコピーする
COPY --from=uv /uv /uvx /bin/

# 仮想環境はソースとは別の場所（/opt/venv）に作る。
# ソースを /app にマウントしても、仮想環境が上書きされないようにするため
ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/models \
    HF_HUB_OFFLINE=1

WORKDIR /app

# 依存関係だけを先にインストールする（ソースの変更でキャッシュが無効にならないようにする）
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen

COPY . .

EXPOSE 8000

# 1 プロセスで動かす（モデルを2回読み込まないため）。
# --reload は使わない（変更のたびにモデルを読み込み直すと時間がかかるため。変更したら起動し直す）
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
