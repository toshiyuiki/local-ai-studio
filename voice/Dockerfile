# ローカルAIスタジオ：日本語の文章から声を作る API（Style-Bert-VITS2 + FastAPI。CPU 版 PyTorch）
# 28_api_voice.md の「2.」の「イメージの作り方」
FROM ghcr.io/astral-sh/uv:0.13.8 AS uv

# 試しで Style-Bert-VITS2 2.5.0 が動いた版（ほかのコンテナの 3.12 とは違う）
FROM python:3.11-slim-bookworm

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
    HF_HUB_OFFLINE=1 \
    HF_HUB_DISABLE_PROGRESS_BARS=1

WORKDIR /app

# 依存関係だけを先にインストールする（ソースの変更でキャッシュが無効にならないようにする）。
# 使う依存はどれも x86_64 の wheel があるため、ビルドの道具（build-essential など）は入れない
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen

# 読みの辞書（open_jtalk の辞書、22.6MB）を、イメージを作るときに取っておく。
# 入れておかないと、最初の生成のときに GitHub から取りに行く（試しで約 30 秒かかった）
RUN python -c "import pyopenjtalk; pyopenjtalk.g2p('テスト')"

COPY . .

# root ではないユーザーで動かす（名前の voice は Debian のグループにあり、使えない）
RUN useradd --system --create-home --shell /usr/sbin/nologin sbv2
USER sbv2

EXPOSE 8000

# 1 プロセスで動かす（生成を 1 本ずつ順に行い、モデルを 2 回読み込まないため）。
# --reload は使わない（コードを変えたら docker compose restart voice）
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
