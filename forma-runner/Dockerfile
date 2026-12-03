# ローカルAIスタジオ：3D モデルの台本を計算する API（Forma の CLI + FastAPI）
# 26_api_model3d.md の「2.」の「イメージの作り方」

# --- 1 段目：Forma のコマンドをソースからビルドする ---
# 公式の Dockerfile は使わない（そのままではビルドできないため）
FROM rust:1.83-alpine AS forma
ARG FORMA_VERSION=v0.4.2
ARG FORMA_COMMIT=2d6fa78ad0f27eba6f03ef04ba0444c97ddd0a7c
RUN apk add --no-cache git musl-dev
WORKDIR /src
# 決めた版のソースを取り、コミットが違えば止める
RUN git clone --depth 1 --branch "$FORMA_VERSION" https://github.com/wrong-nebula/forma.git . && \
    test "$(git rev-parse HEAD)" = "$FORMA_COMMIT"
# RUSTFLAGS の +crt-static は付けない（proc-macro にもかかって失敗する。Alpine の Rust は既定で静的リンクする）。
# grammar/ はソースに含まれている（forma-lang が include_str! で埋め込む）
RUN cargo build --release -p forma-cli && strip target/release/forma

# --- 2 段目：Python + FastAPI（image-embedder と同じベース） ---
FROM ghcr.io/astral-sh/uv:0.13.8 AS uv

FROM python:3.12-slim-bookworm

# uv の実行ファイルだけをコピーする
COPY --from=uv /uv /uvx /bin/
# Forma のコマンド（静的リンク）だけをコピーする
COPY --from=forma /src/target/release/forma /usr/local/bin/forma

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

# Forma のコマンドは root ではないユーザーで動かす
RUN useradd --system --no-create-home --shell /usr/sbin/nologin forma
USER forma

EXPOSE 8000

# 1 プロセスで動かす（計算を 1 本ずつ順に行うため）
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
