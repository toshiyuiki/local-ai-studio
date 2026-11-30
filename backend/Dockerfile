# ローカルAIスタジオ：バックエンド（FastAPI）
FROM ghcr.io/astral-sh/uv:0.13.8 AS uv

FROM python:3.13.18-slim-trixie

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
    PYTHONUNBUFFERED=1

WORKDIR /app

# 依存関係だけを先にインストールする（ソースの変更でキャッシュが無効にならないようにする）
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen

COPY . .

EXPOSE 8000

# 起動時に DB を最新の状態にしてから（最初の管理者を作るために users テーブルが必要なため）、
# Uvicorn を起動する。exec で置き換えて、停止のシグナルが Uvicorn に届くようにする
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"]
