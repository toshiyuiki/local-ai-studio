# 08. バックエンドのフェーズごとの追加

`04_backend_base.md`（バックエンドの土台）のあとに、フェーズごとに足した決まり。前は 04 の「9.」〜「20.」だった（フェーズ20 の `feature/20-spec-split` で分けた。番号は 8 を引いた）。

## 1. 認証の作業（`feature/2-auth`）での追加

> ステータス：決定（2026-11-13）

API の仕様は `20_api_auth_user_project.md` の「2. 認証」、テーブルは `30_data_auth_user_project.md` を参照。

### 追加するライブラリ

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| パスワードのハッシュ化 | argon2-cffi | 25.1.0 | Argon2id。Python 3.13 に対応。既定の設定（RFC 9106 の低メモリ向けの設定）を使う |

- 依存する argon2-cffi-bindings は、`uv.lock` で固定する。最新の 26.2.0 は 2026-11-13（当日）の公開のため、1つ前の 26.1.0（2026-08-20 公開）で固定する（公開直後の版の不具合を避けるため）。`pyproject.toml` に `argon2-cffi-bindings==26.1.0` を書く
- 候補だった pwdlib（0.3.1）は、argon2-cffi を包むライブラリ。使うのは Argon2id だけなので、直接 argon2-cffi を使い、依存を減らす

### 設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `INITIAL_ADMIN_LOGIN_ID` | 最初の管理者のログイン ID | `admin` |
| `INITIAL_ADMIN_PASSWORD` | 最初の管理者のパスワード（8〜128文字） | `change-me-admin` |

- `.env.example` に上の2つを追加し、docker-compose.yml の `backend` の `environment` で渡す（`${INITIAL_ADMIN_LOGIN_ID:-}` のように、未設定でもエラーにしない）
- 最初の管理者を作ったあとは、`.env` の値を消してもよい（ユーザーが1人以上いれば使わない）
- セッションの ID はランダムな文字列を DB で照合するため、署名用の秘密鍵は使わない

### 起動時の処理

- backend の起動時に、`alembic upgrade head` を自動で実行してから Uvicorn を起動する
  - 最初の管理者を作るには users テーブルが必要なため。手動の `alembic upgrade head` を忘れても動くようにする
  - Dockerfile の起動コマンドを `sh -c "alembic upgrade head && uvicorn ..."` に変える
- そのあと、FastAPI の起動時の処理（lifespan）で最初の管理者を作る（`APP_ENV=test` のときは作らない）

### 追加するファイル

```
backend/
├── alembic/versions/
│   └── xxxx_create_users_sessions.py  # users・sessions を作る
├── app/
│   ├── main.py                 # lifespan（最初の管理者）と、Content-Type の確認を追加
│   ├── core/
│   │   ├── config.py           # INITIAL_ADMIN_* を追加
│   │   └── security.py         # パスワードのハッシュ化・照合、セッションの ID の生成とハッシュ値
│   ├── models/
│   │   ├── user.py
│   │   └── session.py          # ログインのセッション（UserSession。DB のセッションと区別する）
│   ├── schemas/
│   │   └── auth.py             # リクエスト・レスポンスの型（Pydantic）
│   ├── services/
│   │   ├── auth.py             # ログイン、ログアウト、セッションの確認、パスワードの変更
│   │   └── initial_admin.py    # 最初の管理者の作成
│   └── api/
│       ├── deps.py             # get_current_user（ログイン必須）、require_admin（管理者のみ）、get_my_project（参加しているプロジェクト）、feature_project（機能が有効なプロジェクト）
│       └── routes/
│           └── auth.py         # /api/auth/...
└── tests/
    ├── test_auth.py
    ├── test_initial_admin.py
    └── test_csrf.py
```

- `require_admin` は、管理者の API を作る `feature/2-user-project` で使う。この作業では作ってテストだけ書く

### テスト

- ログイン：成功（Cookie の属性、`me` と同じ形）、パスワードの誤り・存在しない ID・無効なユーザーで同じ 401
- ログイン時に古いセッションが削除される
- `GET /api/auth/me`：ログインしていない・期限切れのセッション（行も削除される）で 401。`projects` は空の配列（この作業の時点。`feature/2-user-project` からは、参加しているプロジェクトを返す。テストは `test_projects.py`）
- ログアウト：セッションの行と Cookie が消える。ログインしていなくても 204
- パスワードの変更：成功で、ほかのセッションだけが消える。今のパスワードの誤りで 400。文字数の誤りで 422
- `Content-Type` のない POST が 415 になる
- 最初の管理者：ユーザーが0人なら作る、1人以上なら何もしない、値が未設定・規則に合わないときは作らない
- `require_admin`：一般ユーザーで 403、管理者で通る

## 2. フェーズ3（チャット）での追加

> ステータス：決定（2026-11-14）

API の仕様は `21_api_llm_chat.md`、テーブルは `31_data_llm_chat.md` を参照。

### HTTP クライアントを httpx2 に切り替える

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| HTTP クライアント | httpx2 | 2.16.0（2026-10-21 公開） | httpx の後継。Pydantic が保守し、API は httpx と同じ。Ollama の呼び出し（`AsyncClient`）と、テストの `TestClient` の両方で使う |

- httpx2 は、Ollama の呼び出しで使うため、`dev` ではなく本体の依存（`dependencies`）に入れる
- `dev` の httpx 0.28.1 は外す。Starlette の `TestClient` は httpx2 があればそれを使うため、`04_backend_base.md` の「2.」の非推奨の警告が出なくなる
- 決めた理由：httpx は更新が止まりがちで、Starlette も httpx2 を求めている。後で切り替えるより、Ollama の呼び出しを書く前に切り替えるほうが手間が少ないため（2026-11-14）
- 非同期のテストは anyio の pytest プラグイン（`@pytest.mark.anyio`）を使う。anyio は FastAPI の依存として入っているため、pytest-asyncio は入れない

### 設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `OLLAMA_BASE_URL` | Ollama の接続先 | `http://ollama:11434`（既定） |

- docker-compose.yml の `backend` の `environment` で渡し、`depends_on` に `ollama`（`condition: service_started`）を加える。Ollama が動いていなくても、チャット以外の画面は使えるようにする
- `ollama` の `environment` に `OLLAMA_NUM_PARALLEL: "1"` を加える（応答を1件ずつ作る。`01_architecture.md` の「5.」）

### Ollama の呼び出しの置き場所

- `app/services/ollama.py` に `OllamaClient`（モデルの一覧、チャットのストリーミング）を作り、`app/api/deps.py` の `get_ollama_client` で API に渡す
- API から Ollama を呼ぶときの共通の処理（503 への変換、呼ぶ前に DB のトランザクションを終える）は `app/api/ollama.py` に置く
- `AsyncClient` は FastAPI の起動時の処理（lifespan）で1つ作り、終了時に閉じる
- テストでは、`app.dependency_overrides` で偽物に差し替える（`21_api_llm_chat.md` の「7.」）

### DB との組み合わせ

- DB は同期版のまま使う（`04_backend_base.md` の「2.」）。ストリーミングの API は `async` で書き、DB の読み書き（ユーザーのメッセージ・応答の保存）は、その時だけ新しい DB のセッションを開いて、スレッドで実行する（`run_in_threadpool`）
  - ストリーミングの間、DB のセッション（接続）を持ち続けないようにするため

## 3. フェーズ4（RAG）での追加

> ステータス：たたき台（2026-11-19）

API の仕様は `22_api_rag.md`、テーブルは `32_data_rag.md` を参照。

### 追加するライブラリ

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| pgvector の SQLAlchemy 対応 | pgvector | 0.5.1（2026-10-09 公開） | `vector(768)` の列の型と、距離の演算（`cosine_distance`）に使う。ほかのライブラリに依存しない |

- 文書は txt・md だけを扱い、JSON で受け取るため、PDF の読み取り（pypdf など）と python-multipart は入れない（`22_api_rag.md` の「1.」）

### 設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `EMBEDDING_MODEL` | 埋め込みに使う Ollama のモデル | `granite-embedding:278m`（既定） |
| `EMBEDDING_WORKER_ENABLED` | 埋め込みの作業者を動かすか | `true`（既定）。テストでは `false` |

- `EMBEDDING_MODEL` を次元の違うモデルに変えるときは、列の型の変更が必要（`32_data_rag.md`）
- `EMBEDDING_WORKER_ENABLED` は、pytest の `tests/conftest.py` で `false` に切り替える（`APP_ENV` と同じやり方）

### 埋め込みの作業者の置き場所

- `app/services/embedding_worker.py` に作り、FastAPI の起動時の処理（lifespan）で asyncio のタスクとして始め、終了時に止める（`OllamaClient` の `AsyncClient` を使う）
- DB の読み書きは、チャットと同じく、その時だけ新しい DB のセッションを開いてスレッドで実行する（「2.」の「DB との組み合わせ」）
- Uvicorn は1プロセスで動かすため、作業者は1つだけになる

## 4. フェーズ5（画像生成）での追加

> ステータス：たたき台（2026-11-20）。`feature/5-image-models` で `COMFYUI_BASE_URL` と ComfyUI の呼び出し（一覧）を、`feature/5-image-gen` で生成の呼び出し・`IMAGE_WORKER_ENABLED`・生成の作業者を作った（`IMAGE_WORKER_ENABLED` は `EMBEDDING_WORKER_ENABLED` と同じく docker-compose.yml には書かず、既定の `true` で動かす）

API の仕様は `23_api_image.md`、テーブルは `33_data_image.md` を参照。

### 追加するライブラリ

なし。ComfyUI の呼び出しは httpx2 で行い、進捗の受け取りに WebSocket は使わない（`23_api_image.md` の「1.」）。画像は ComfyUI が作った PNG をそのまま保存するため、画像の処理のライブラリ（Pillow など）も入れない。

### 設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `COMFYUI_BASE_URL` | ComfyUI の接続先 | `http://comfyui:8188`（既定） |
| `IMAGE_WORKER_ENABLED` | 生成の作業者を動かすか | `true`（既定）。テストでは `false` |

- docker-compose.yml の `backend` の `environment` で `COMFYUI_BASE_URL` を渡し、`depends_on` に `comfyui`（`condition: service_started`）を加える。ComfyUI が動いていなくても、画像生成以外の画面は使えるようにする
- `IMAGE_WORKER_ENABLED` は、pytest の `tests/conftest.py` で `false` に切り替える（`EMBEDDING_WORKER_ENABLED` と同じやり方）

### ComfyUI の呼び出しと作業者の置き場所

- `app/services/comfyui.py` に `ComfyUIClient` を作り、`app/api/deps.py` の `get_comfyui_client` で API に渡す。`AsyncClient` は lifespan で1つ作り（Ollama とは別。接続先が違うため）、終了時に閉じる
- API から ComfyUI を呼ぶときの共通の処理（503 への変換、呼ぶ前に DB のトランザクションを終える）は、`app/api/ollama.py` と同じ形で `app/api/comfyui.py` に置く
- ワークフローの組み立ては `app/services/image_workflow.py`（DB・ComfyUI に依存しない関数）
- 生成の作業者は `app/services/image_worker.py`。lifespan で asyncio のタスクとして始め、終了時に（ComfyUI の HTTP クライアントを閉じる前に）止める。埋め込みの作業者とは別のタスクにする（Ollama と ComfyUI は別のコンテナで、互いを待たせないため）
- DB の読み書きは、チャット・埋め込みの作業者と同じく、その時だけ新しい DB のセッションを開いてスレッドで実行する（「2.」の「DB との組み合わせ」）
- 画像の取得の API は、DB から読んだバイト列を `Response`（`media_type="image/png"`）で返す

## 5. フェーズ7（画像検索）での追加

> ステータス：たたき台（2026-11-25。image-embedder は `feature/7-image-embedder` の実装に合わせて更新）

API の仕様は `25_api_image_search.md`、テーブルは `35_data_image_search.md`、コンテナは `01_architecture.md` を参照。

### backend に追加するライブラリ

なし。`image-embedder` の呼び出しは httpx2 で行う。画像の形式はバイト列の先頭で確かめ、読み込み・サムネイルは `image-embedder` が行うため、backend には Pillow を入れない（「4.」と同じ）。base64 は Python の標準ライブラリ（`base64.b64decode(..., validate=True)`）で戻す。

### backend の設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `IMAGE_EMBEDDER_BASE_URL` | `image-embedder` の接続先 | `http://image-embedder:8000`（既定） |
| `IMAGE_EMBEDDING_WORKER_ENABLED` | 画像の特徴を作る作業者を動かすか | `true`（既定）。テストでは `false` |
| `IMAGE_SIMILAR_THRESHOLD` | 類似画像の検索で「ほぼ同じ」とするスコア | `0.80`（既定）。0〜1 |

- docker-compose.yml の `backend` の `environment` で `IMAGE_EMBEDDER_BASE_URL` を渡し、`depends_on` に `image-embedder`（`condition: service_started`）を加える。`image-embedder` が動いていなくても、画像検索以外の画面は使えるようにする
- `IMAGE_EMBEDDING_WORKER_ENABLED` は、pytest の `tests/conftest.py` で `false` に切り替える（`EMBEDDING_WORKER_ENABLED` と同じやり方）
- 置き場所は `25_api_image_search.md` の「10.」

### `image-embedder`（新しいコンテナ）

backend とは別のプロジェクトとして、`image-embedder/` に置く。

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| ベースイメージ | `python` | `3.12-slim-bookworm` | ComfyUI と同じ（PyTorch の CPU 版の動作を確かめた組み合わせ） |
| パッケージ管理 | uv | 0.13.8 | backend と同じ。`pyproject.toml` と `uv.lock` で固定する。PyTorch は CPU 版の配布元（`https://download.pytorch.org/whl/cpu`）から入れる |
| 機械学習 | torch | 2.15.0（CPU 版） | ComfyUI と同じ |
| モデルの読み込み | transformers | 5.22.2 | 試し（2026-11-24）で使った版 |
| 画像の前処理（速い版） | torchvision | 0.29.2（CPU 版） | transformers の画像の前処理の速い版が使う。ComfyUI のイメージ（試しで使った）と同じ版で、試しと同じ特徴になる（`feature/7-image-embedder` で追加。入れないと遅い版の前処理になり、試しと計算が変わるおそれがある。入れた形で、試しと同じ特徴になることを確かめた） |
| 画像の読み込み・サムネイル | Pillow | 13.0.0 | 試しで使った版（JPEG・PNG・WebP の読み込み、WebP の書き出し） |
| Web フレームワーク | FastAPI | 0.162.5 | backend と同じ |
| サーバー | Uvicorn | 0.54.0 | backend と同じ。1 プロセスで動かす |
| テスト・静的チェック | pytest・Ruff | 9.2.0・0.17.5 | backend と同じ。テストの TestClient に httpx2（2.16.0）も使う |

- ディレクトリ：`image-embedder/app/main.py`（API）、`app/models.py`（モデルの読み込みと特徴の計算）、`app/images.py`（base64・画像の読み込み・サムネイル）、`tests/`、`Dockerfile`、`pyproject.toml`
- 設定値（環境変数）：`HF_HOME=/models`（`data/image-embedder/hf` をマウントする）、`HF_HUB_OFFLINE=1`、`CHARACTER_MODEL`（既定 `openai/clip-vit-base-patch32`）、`SIMILAR_MODEL`（既定 `facebook/dinov2-base`）、それぞれのリビジョン（`CHARACTER_MODEL_REVISION`・`SIMILAR_MODEL_REVISION`。取得したときのコミットの ID）、`TORCH_NUM_THREADS`（既定 4）、`HF_HUB_DISABLE_PROGRESS_BARS=1`（重みの読み込みの進み具合をログに出さない）。モデル名・リビジョンの既定値は `app/config.py` にも置き、docker-compose.yml で同じ値を渡す（CLIP `3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268`、DINOv2 `f9e44c814b77203eaa57a6bdbbd535f21ede1415`。2026-11-24 の試しで取得した版）。設定値は `app/config.py`（pydantic-settings は入れず、標準ライブラリで読む）
- 前処理は CLIP・DINOv2 とも `AutoImageProcessor` を使う（試しの CLIP は `AutoProcessor` だったが、画像の前処理は同じもので、テキストのトークナイザーを読み込まずに済む）
- 起動：モデルを読み込んだあと、白い画像で 1 回計算しておく（最初の計算だけ、重みのファイルを読むため 30 秒ほどかかったため。`feature/7-image-embedder` の確認）。起動から使えるまで約 30 秒。Uvicorn は `--reload` を使わない（変更のたびにモデルを読み込み直すと時間がかかるため。コードを変えたら `docker compose restart image-embedder`）
- モデルの取得：`app/download.py` を作り、`scripts/setup-models.ps1` から `docker compose run --rm --no-deps -e HF_HUB_OFFLINE=0 image-embedder python -m app.download` で呼ぶ。設定・前処理の設定・重み（`model.safetensors`、なければ `pytorch_model.bin`）だけを `snapshot_download` で取る（CLIP の取得する版には safetensors がない）
- 特徴の計算は、2026-11-24 の試しのスクリプト（`similarity_trial.py`。手元の `data/similarity-trial/` に置いたもので、Git には含めない。`25_api_image_search.md` の「1.」）と同じにする：CLIP は `get_image_features` の結果、DINOv2 は `last_hidden_state` の先頭（CLS）。どちらも長さ 1 に正規化する
- 特徴の計算は `torch.no_grad()` で、1件ずつ順に行う（API の中で、スレッドが 1 本の `ThreadPoolExecutor` を lifespan で作り、画像の読み込み・サムネイル・計算をそこで実行する。はじめは `asyncio.Lock` とスレッドの形だったが、待っている側が取り消されると Lock が外れて計算が重なりうるため変えた。レビューの指摘）
- 画像の形式：`Image.open` で読み込みを試す形式を JPEG・PNG・WebP に絞る。Pillow が MPO と判定する JPEG（複数の画像の情報が付いたもの。HDR の情報を持つスマートフォンの写真など）も受け付け、応答の `format` は `JPEG` にする。16 ビットのグレー（`I;16`）は 256 で割って 8 ビットにしてから RGB にする（レビューの指摘）
- テスト：モデルを読み込まずに動かせるよう、特徴を作る部分を差し替える（`25_api_image_search.md` の「10.」）。コマンドは `docker compose exec image-embedder pytest` など、README.md の「テスト・静的チェック」に足す
- バックアップ：モデルは `scripts/backup.ps1` の `-IncludeModels` のときに `data/image-embedder/hf` も写す（`07_backup.md` を直す）

## 6. フェーズ9（3D モデル）での追加

> ステータス：たたき台（2026-12-03）

API の仕様は `26_api_model3d.md`、テーブルは `36_data_model3d.md`、コンテナは `01_architecture.md` を参照。

### backend に追加するライブラリ

なし。forma-runner の呼び出しは httpx2 で行う。base64 は Python の標準ライブラリで戻す。

### backend の設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `FORMA_RUNNER_BASE_URL` | forma-runner の接続先 | `http://forma-runner:8000`（既定） |
| `FORMA_TIME_LIMIT_SEC` | 1 本の計算の上限（秒）。backend ではエラーの文に使う | `10`（既定） |
| `FORMA_MAX_OUTPUT_MB` | できた GLB の上限（MB）。同上 | `10`（既定） |

- 上限の 2 つは、docker-compose.yml で forma-runner と backend に同じ値を渡す（`.env` に書けば両方が変わる）
- docker-compose.yml の `backend` の `depends_on` に `forma-runner`（`condition: service_started`）を加える。forma-runner が動いていなくても、3D モデル以外の画面は使えるようにする
- 置き場所は `26_api_model3d.md` の「8.」

### `forma-runner`（新しいコンテナ）

backend とは別のプロジェクトとして、`forma-runner/` に置く。image-embedder と同じ作りにする。

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| Forma | `wrong-nebula/forma` | `v0.4.2`（コミット `2d6fa78ad0f27eba6f03ef04ba0444c97ddd0a7c`） | CLI（`forma`）だけを使う。ビルドのしかたは `26_api_model3d.md` の「2.」の「イメージの作り方」。GPL-3.0-or-later |
| Forma のビルド | `rust` | `1.83-alpine` | Forma の公式の Dockerfile と同じ版（試しでビルドできた） |
| ベースイメージ | `python` | `3.12-slim-bookworm` | image-embedder と同じ。Forma のコマンドは静的リンクなので、Debian でも動く（試しで確かめた） |
| パッケージ管理 | uv | 0.13.8 | backend と同じ |
| Web フレームワーク | FastAPI | 0.162.5 | backend と同じ |
| サーバー | Uvicorn | 0.54.0 | backend と同じ。1 プロセスで動かす |
| テスト・静的チェック | pytest・Ruff | 9.2.0・0.17.5 | backend と同じ。テストの TestClient に httpx2（2.16.0）も使う |

- ディレクトリ：`forma-runner/app/main.py`（API）、`app/runner.py`（一時フォルダ・別のプロセスでの実行・上限）、`app/guide_notes.md`（LLM 用の説明に足す注意）、`app/config.py`、`tests/`、`Dockerfile`、`pyproject.toml`
- 設定値（環境変数）：`FORMA_BIN`（既定 `/usr/local/bin/forma`）、`FORMA_TIME_LIMIT_SEC`（既定 10）、`FORMA_MEMORY_LIMIT_MB`（既定 1024）、`FORMA_MAX_OUTPUT_MB`（既定 10）、`FORMA_RENDER_SIZE`（プレビューの大きさ。既定 512）。設定値は `app/config.py`（image-embedder と同じく標準ライブラリで読む）
- 別のプロセスの動かし方：`subprocess.run`（`timeout`、`cwd` は一時フォルダ）。`preexec_fn` で `RLIMIT_AS`（メモリ）と `RLIMIT_CPU`（soft は上限の秒 + 1、hard はさらに + 1）を付ける。`preexec_fn` はスレッドがあるところでは安全でない（fork と exec の間で止まるおそれ）と Python の説明にあるが、子プロセスで呼ぶのは `setrlimit` だけで、計算も 1 本ずつのため、このままにする（レビューで確かめた。問題が出たら `prlimit` のコマンドを前に付ける形に変える）。数値を取るための読み込み直し（`/eval` の「5.」）にも同じ上限が付くため、1 回の `/eval` は最大で上限の約 2 倍の時間がかかる。読み込み直しの失敗は `crashed` にする。試作（`data/forma-trial/runner_proto.py`。Git に含めない）で、止まらない台本が 10.01 秒で止まることを確かめた
- 計算は 1 本ずつ順に行う（スレッドが 1 本の `ThreadPoolExecutor` を lifespan で作り、そこで実行する。image-embedder と同じ）
- Forma のコマンドは root ではないユーザーで動かす（Dockerfile でユーザーを作り、`USER` で切り替える）
- 起動：`forma --version` で版を確かめ（`v0.4.2` と違えば起動しない）、`forma spec` の出力と `guide_notes.md` から LLM 用の説明を作っておく
- テスト：本物の Forma のコマンドを使う（`26_api_model3d.md` の「8.」）。コマンドは `docker compose exec forma-runner pytest` など、README.md の「テスト・静的チェック」に足す
- バックアップ：forma-runner は保存するデータを持たない（3D モデルは DB にある）。`07_backup.md` は変えない

## 7. フェーズ10（効果音）での追加

> ステータス：たたき台（2026-12-05）

API の仕様は `27_api_sound.md`、テーブルは `37_data_sound.md`、モデルは `01_architecture.md` の「3.」を参照。

### backend に追加するライブラリ

なし。ComfyUI の呼び出しは今の `ComfyUIClient`（httpx2）に足す。

### backend の設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `SOUND_MODEL` | 効果音のモデルのファイル名（ComfyUI の checkpoints） | `stable-audio-open-1.0.safetensors`（既定） |
| `SOUND_TEXT_ENCODER` | 効果音の文章の読み取りのモデルのファイル名（ComfyUI の text_encoders） | `t5-base.safetensors`（既定） |
| `SOUND_WORKER_ENABLED` | 効果音の作業者を動かすか。テストでは `false` | `true`（既定） |

### 作業者と共通の処理の置き場所

- 効果音の作業者は `app/services/sound_worker.py`。画像生成の作業者（`image_worker.py`）とは別の asyncio のタスクとして、lifespan で始めて終了時に止める（「4.」と同じ）
- 2 つの作業者で共通の流れ（queued の生成の取り出し、ComfyUI に送って待つ、取り消しへの対応、失敗・中断の保存）は `app/services/comfyui_jobs.py` に置く（`refactor/11` から、ComfyUI に依存しない部分は `generation_jobs.py`。下の補足）。作業者ごとに違う部分（テーブル、ワークフロー、使うファイルの確認、出力の取り出しと保存、失敗の文）は `GenerationKind` で渡す
  - `refactor/11`：そのうち ComfyUI に依存しない部分（取り出し・完了と失敗の保存・中断の保存・ループと、中断・時間切れの失敗の文）は `app/services/generation_jobs.py` に分けた（ボイスの作業者も使うため）。`comfyui_jobs.py` には ComfyUI に送って待つ・取り消し・後片付けの流れが残る。ループ・中断の件数のログは `app.services.generation_jobs` のロガーから出る（文は前と同じ）
- ワークフローの組み立ては `app/services/sound_workflow.py`（DB・ComfyUI に依存しない関数）
- 画像生成と効果音の生成で共通の値は、どちらの機能でもない置き場所に置き、両方から import する（`refactor/10`）
  - テーブルの値（状態、`comfyui_prompt_id`・`error_message` の最大の長さ、シードの最大値）：`app/models/generation.py`
  - 作成・取り消し・削除の上限（1人 3 件）と例外：`app/services/generations.py`

### docker-compose.yml・スクリプト

- backend の environment に `SOUND_MODEL`・`SOUND_TEXT_ENCODER` を足す（`.env` で変えられる。既定は上の表の値。`.env.example` にも書く）
- comfyui に `./data/comfyui/models/text_encoders:/app/ComfyUI/models/text_encoders` のマウントを足す。comfyui のイメージ（ComfyUI v0.45.2）は変えない
- `scripts/setup-models.ps1` に、効果音のモデル（`Comfy-Org/stable-audio-open-1.0` の `stable-audio-open-1.0.safetensors`）と T5（`google-t5/t5-base` の `model.safetensors` を `t5-base.safetensors` として）を足す。すでにファイルがあれば取らない（今のモデルと同じ）
- バックアップ（`07_backup.md`）：`-IncludeModels` は `data/comfyui/models` をまるごと写すため、スクリプトは変えない（`text_encoders/` も入る）。モデルを含むバックアップは約 4.3GB から約 10GB になる。`07_backup.md` と `docs/operations.md` の大きさの記述も直す

## 8. フェーズ11（ボイス）での追加

> ステータス：たたき台（2026-12-05）

API の仕様は `28_api_voice.md`、テーブルは `38_data_voice.md`、コンテナとモデルは `01_architecture.md` を参照。

### backend に追加するライブラリ

なし。`voice` の呼び出しは httpx2 で行う。base64 は Python の標準ライブラリで戻す。

### backend の設定値

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `VOICE_BASE_URL` | `voice` の接続先 | `http://voice:8000`（既定） |
| `VOICE_WORKER_ENABLED` | ボイスの作業者を動かすか。テストでは `false` | `true`（既定） |

- docker-compose.yml の `backend` の `depends_on` に `voice`（`condition: service_started`）を加える。`voice` が動いていなくても、ボイス以外の画面は使えるようにする
- 作業者は `app/services/voice_worker.py`。画像生成・効果音の作業者とは別の asyncio のタスクとして、lifespan で始めて終了時に止める
- 置き場所は `28_api_voice.md` の「9.」
- 実装で決めた点（`feature/11-voice-api`）：`app/services/comfyui_jobs.py` の取り出し・完了と失敗の保存（`claim_next`・`save_completed`・`save_error`）を、テーブルと値の作り方・保存の仕方を引数で受け取る、ComfyUI に依存しない関数にし、ボイスの作業者からも使う。画像生成・効果音の動きは変えない。`refactor/11` で、これらと `mark_interrupted`・`run_worker` を `app/services/generation_jobs.py` へ移した

### `voice`（新しいコンテナ）

backend とは別のプロジェクトとして、`voice/` に置く。image-embedder・forma-runner と同じ作りにする。

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| ベースイメージ | `python` | `3.11-slim-bookworm` | 試しで Style-Bert-VITS2 2.5.0 が動いた版（ほかのコンテナの 3.12 とは違う） |
| パッケージ管理 | uv | 0.13.8 | backend と同じ。PyTorch は CPU 版の配布元（`https://download.pytorch.org/whl/cpu`）から入れる |
| 声の生成 | style-bert-vits2 | 2.5.0 | AGPL-3.0。ライブラリ版（`TTSModel`）を使う |
| 機械学習 | torch | 2.15.0（CPU 版） | ComfyUI・image-embedder と同じ |
| 数値計算 | numpy | 1.26.4（`<2`） | 読みの辞書のライブラリ（pyopenjtalk-dict）が numpy 1 系向けのため（`28_api_voice.md` の「1.」の試しの結果） |
| BERT の読み込み | transformers | 4.57.6（`<5`） | 5 系は BERT を float16 で読み込み、声のモデルと型が合わないため |
| FLAC への変換 | soundfile | 0.14.0 | 試しで使った版 |
| Web フレームワーク | FastAPI | 0.162.5 | backend と同じ |
| サーバー | Uvicorn | 0.54.0 | backend と同じ。1 プロセスで動かす |
| テスト・静的チェック | pytest・Ruff | 9.2.0・0.17.5 | backend と同じ。テストの TestClient に httpx2（2.16.0）も使う |

- 上の表にない依存（pyopenjtalk-dict・pyworld など）は、style-bert-vits2 が求める版を `uv.lock` で固定する
- setuptools は 79.0.1 に固定する（`feature/11-voice-runner` で追加）。読みの辞書のライブラリ（pyopenjtalk）が `pkg_resources` を import するが、新しい版（81 以降）にはそれがなく、イメージを作るときの辞書の取得で止まったため。試しのイメージと同じ版
- ディレクトリ・API・イメージの作り方は `28_api_voice.md` の「2.」「9.」
- 設定値（環境変数）：`VOICE_BERT_DIR`（既定 `/models/bert`）、`VOICE_MODELS_DIR`（既定 `/models/voices`）、`TORCH_NUM_THREADS`（既定 8。試しと同じ）、`HF_HUB_OFFLINE=1`（実行中にモデルを取りに行かない）。設定値は `app/config.py`（image-embedder と同じく標準ライブラリで読む）
- docker-compose.yml：`./data/voice:/models:ro` をマウントし、ポート 8190 をホストに公開する（開発中の確認用）
- テスト：コマンドは `docker compose exec voice pytest` など、README.md の「テスト・静的チェック」に足す

### スクリプト・バックアップ

- `scripts/setup-models.ps1` に、BERT（`ku-nlp/deberta-v2-large-japanese-char-wwm` の `config.json`・`model.safetensors`・`special_tokens_map.json`・`tokenizer_config.json`・`vocab.txt`）と声（`litagin/style_bert_vits2_jvnv` の `jvnv-F1-jp/`・`jvnv-M1-jp/` の 3 つずつのファイル）を足す。今のモデルと同じく Hugging Face の URL から取り、すでにファイルがあれば取らない。URL は `resolve/main` ではなく、コミットの ID（`01_architecture.md` の「3.」）で固定する
- バックアップ（`07_backup.md` の「7.」）：`-IncludeModels` のときに `data/voice` も写す

## 9. フェーズ13（backend の整理）での追加

> ステータス：決定（2026-12-06）

### 外部サービスを呼んだときの httpx2 の例外の分け方

外部サービス（Ollama・ComfyUI・image-embedder・forma-runner・voice）のクライアント（`app/services/`）は、httpx2 の送信の例外を次のように分ける。

| httpx2 の例外 | 変える先 | 例 |
|---|---|---|
| `TransportError`（とその子） | 接続できない（`*UnavailableError`） | 接続の失敗、タイムアウト、通信の途切れ |
| それ以外の `HTTPError` | 想定しない応答（`OllamaChatError`・`OllamaEmbedError`・`ComfyUIError`・`ImageEmbedderError`・`FormaRunnerError`・`VoiceServiceError`） | 応答の圧縮が壊れている（`DecodingError`）、リダイレクトが多すぎる（`TooManyRedirects`） |

- サービスごとに決めた区別は今までどおりにする。voice の時間切れ（`28_api_voice.md` の「9.」）、ComfyUI の一覧は何でも 503（`23_api_image.md` の「3.」）、Ollama の一覧・チャット・埋め込み（`21_api_llm_chat.md`・`22_api_rag.md`）
- 想定しない応答は、API では 503（各サービスの「接続できません」の文。backend のログに出す）、作業者ではサービスごとの「想定しない応答」の扱いになる。各 API 仕様の「想定しない応答は 503」に合わせるため
- 決めた理由：image-embedder・forma-runner・voice のクライアントは `TransportError` しか捕まえていなかった。そのため、`DecodingError` などは httpx2 の例外のまま API まで上がり、503 ではなく 500 になっていた。ComfyUI と Ollama は、すでに `HTTPError` まで捕まえている（2026-12-06）

### 外部サービスの呼び出しの共通の処理の置き場所（`refactor/13`）

- API から呼ぶとき：`app/api/external_service.py` の `call_service_or_503`（呼ぶ前に DB のトランザクションを終え（「2.」）、接続できない・想定しない応答を 503 に変える。想定しない応答は、サービスごとのファイルのロガーに出す）。サービスごとの `call_ollama_or_503`・`call_comfyui_or_503`・`call_image_embedder_or_503`・`call_forma_runner_or_503`・`call_voice_or_503`（`app/api/<サービス>.py`）がこれを使い、400 への変換（image-embedder・forma-runner）はそれぞれで行う
- クライアントの応答の確かめ：`app/services/http_service.py`（エラーの応答・JSON・400 の `{code, message}` の detail・base64・整数・有限の数・埋め込みの値（float32 に入るか・すべて 0 でないか。「10.」）の確かめ）。投げる例外は、サービスごとの想定しない応答の例外を引数で渡す。送信の例外の変換（上の表）は、サービスごとの区別がある所（Ollama・ComfyUI の一覧、voice）は各クライアントに置き、ほかは `http_service.py` の `map_send_errors` を使う（フェーズ14 の `refactor/14` から。「10.」の最後）

## 10. フェーズ14（外部サービスの応答の数の確かめ）での追加

> ステータス：決定（2026-12-06）

フェーズ13 で見つけた、外部サービスの応答の数の確かめの漏れを直す（`feature/14-number-check`）。

### 直すこと

| 対象 | 今の動き | 直したあと |
|---|---|---|
| `http_service.py` の `parse_finite_number`（forma-runner の寸法、image-embedder の特徴、voice の長さで使う） | float に入らないほど大きい整数（例：`1` の後ろに `0` が 400 個）だと、`float()` が `OverflowError` を投げる。サービスの例外に変わらず、API では 500、作業者では「想定しない例外」になる | `OverflowError` も、引数で渡したサービスの想定しない応答の例外にする（API では 503、作業者ではサービスごとの「想定しない応答」の扱い。「9.」と同じ） |
| `ollama.py` の埋め込み（`_to_vector`） | 大きすぎる整数は上と同じく `OverflowError`（RAG の送信では途中で例外のまま終わる）。NaN・Infinity（Python の json は `NaN`・`Infinity`・`1e400` を読める）を確かめておらず、そのまま DB に保存・検索しようとして、pgvector のエラーになる | 1 つずつ `parse_vector_value`（`OllamaEmbedError`。下の「DB の列に入らない値」）で確かめる。数でない・有限でない・大きすぎるときは `OllamaEmbedError`（作業者は「埋め込みを作れませんでした」、RAG の送信は応答の失敗。`22_api_rag.md` の「4.」「6.」の今の扱い） |

- 値の範囲（負を許すか）は今までどおり。埋め込みは負の数を許す
- 大きすぎる整数の判定は `float()` が `OverflowError` を投げるかで決める（float の最大値（約 1.8e308）を超える整数）

### DB の列に入らない値（レビューの指摘で追加。2026-12-06）

float64 の有限の数・Python の整数として正しくても、保存する DB の列に入らない値は、保存のときに DB のエラー（API では 500、作業者では「想定しない例外」）になる。応答を読むときに、上と同じくサービスの想定しない応答の例外にする。

| 値 | 保存する列 | 受け取る範囲 |
|---|---|---|
| 埋め込みの値（Ollama の埋め込み、image-embedder の 2 つの特徴） | pgvector の `vector`（float32） | 絶対値が float32 の最大値（約 3.4e38）以下。`http_service.py` の `parse_vector_value` で確かめる。float32 で 0 になるほど小さい値（例：`1e-50`）は、pgvector が 0 にするので受け取る。ただし「すべて 0 の値は拒む」（image-embedder の特徴は `25_api_image_search.md`、Ollama の埋め込みは下の「Ollama のすべて 0 の埋め込み」）は、float32 に丸めた値（`round_to_float32`）で判定する（`1e-50` だけの値は DB では 0 になり、コサイン距離が NaN になるため） |
| forma-runner の `vertex_count`・`face_count`・`components`・`elapsed_ms`、image-embedder の `width`・`height` | `integer` | 2^31 - 1 以下（Ollama のトークン数と同じ）。`http_service.py` の `is_non_negative_int`・`is_positive_int` で確かめる（使う所はすべて `integer` の列に入れるため、関数の中で上限を見る） |
| voice の `duration_sec` | `voice_generations.audio_seconds`（`numeric(5,1)`。小数第 1 位に丸めて入れる） | 9999.9 以下 |

- forma-runner の寸法（`double precision`）は float64 の有限の数ならすべて入るので、上のまま
- 実際の外部サービスがこの範囲を超える値を返すことはまずない。壊れた応答で 500 にしないための確かめ

### テスト

- `parse_finite_number`：大きすぎる整数で、渡した例外になる
- 各クライアント（forma-runner・image-embedder・voice・Ollama の埋め込み）：応答に大きすぎる整数があると、サービスの想定しない応答の例外になる
- Ollama の埋め込み：`NaN`・`Infinity`・`-Infinity` があると `OllamaEmbedError`
- `parse_vector_value`・`is_non_negative_int`・`is_positive_int`：範囲の境目（ちょうど上限は受け取り、超えると拒む）
- 各クライアント：上の表の範囲を超える値があると、サービスの想定しない応答の例外になる

### 合わせて直す文書

- `04_backend_base.md` の「3.」のディレクトリ構成に、フェーズ7（画像検索）・フェーズ9（3D モデル）で作ったファイルを書き足す（models・schemas・services・api・routes・tests・マイグレーション）

### Ollama のすべて 0 の埋め込み（`feature/14-zero-embedding`）

> ステータス：決定（2026-12-06）

| 今の動き | 直したあと |
|---|---|
| Ollama の埋め込みが float32 に丸めるとすべて 0（`[0, 0, ...]`・`[1e-50, ...]`）でも受け取る。コサイン距離が NaN になるため、文書のチャンクなら検索でいつも最後に並び、RAG の質問なら距離で並べられず、関係のないチャンクを ID の順に根拠として使う。どちらもエラーにならないので気づけない | `_to_vector` で、float32 に丸めた値（`round_to_float32`）がすべて 0 なら `OllamaEmbedError` にする（image-embedder の特徴と同じ決まり。`25_api_image_search.md` の「2.」）。作業者は「埋め込みを作れませんでした」、RAG の送信は応答の失敗（`22_api_rag.md` の「4.」「6.」の今の扱い） |

- テスト：`[0, 0]`・`[0.0, -0.0]`・`[1e-50, 1e-50]` は `OllamaEmbedError`。1 つでも float32 で 0 でない値（例：`[0, 1e-45]`）があれば受け取る

### 送信の例外の変換の共通化（`refactor/14`）

> ステータス：決定（2026-12-06）

「9.」の表の分け方（`TransportError` は接続できない、それ以外の `HTTPError` は想定しない応答）を、`app/services/http_service.py` の共通の処理にして、サービスごとの区別のない所で使う。動きは変えない（リファクタリング）。

- 共通の処理：`map_send_errors(unavailable, unexpected)`。`with` 文で使い、中で起きた `TransportError` を `unavailable`、それ以外の `HTTPError` を `unexpected` に変える（元の例外は `from` でつなぐ）。ほかの例外はそのまま通す。`with` 文の形にするのは、応答を少しずつ読む Ollama のチャット（ストリーミング）でも使えるようにするため
- 使う所（今の try/except をそのまま置き換える）

| クライアント | 処理 | unavailable | unexpected |
|---|---|---|---|
| `ollama.py` | チャット（`chat`） | `OllamaUnavailableError` | `OllamaChatError` |
| `ollama.py` | 埋め込み（`embed`） | `OllamaUnavailableError` | `OllamaEmbedError` |
| `comfyui.py` | 一覧以外の送信（`_request`。エラーの応答の確かめも中に入れたまま） | `ComfyUIUnavailableError` | `ComfyUIError` |
| `image_embedder.py` | 特徴を作る（`embed`） | `ImageEmbedderUnavailableError` | `ImageEmbedderError` |
| `forma_runner.py` | 送信（`_request`） | `FormaRunnerUnavailableError` | `FormaRunnerError` |

- 使わない所（サービスごとの区別があるため、今の try/except を残し、使わない理由をコメントに書く）：Ollama の一覧（何でも `OllamaUnavailableError`。`21_api_llm_chat.md`）、ComfyUI の一覧（何でも `ComfyUIUnavailableError`。`23_api_image.md` の「3.」）、voice（時間切れを接続できないときと分ける。`28_api_voice.md` の「9.」）
- 決めた理由：新しく外部サービスのクライアントを足したときに、`HTTPError` を捕まえ忘れる（フェーズ13 で直した不具合）のを防ぐため（ユーザーが採用。2026-12-06）
- テスト：`map_send_errors` の 3 つの分かれ方（`TransportError`・それ以外の `HTTPError`・ほかの例外）。各クライアントの今のテストは、そのまま通ること

## 11. フェーズ15（終了時の後片付け）での追加

> ステータス：決定（2026-12-06）

`app/main.py` の lifespan の終了時の処理を、途中で例外が起きても残りの後片付けを続けるようにする（`feature/15-lifespan-close`）。

### 今の動きと直したあと

| 場面 | 今の動き | 直したあと |
|---|---|---|
| 終了時に、5 つの HTTP クライアント（Ollama・ComfyUI・image-embedder・forma-runner・voice）の `aclose` のどれかが例外を投げる | 後ろのクライアントを閉じない | 例外は backend のログに出して（`logger.exception` と同じ形）、残りのクライアントも閉じる。lifespan の外へは出さない（下の「aclose の例外を外へ出さない理由」） |
| 作業者がキャンセルより前に例外で終わっていた（作業者は `Exception` を捕まえて続けるので、ふつうは起きない） | `await worker` がその例外を投げ、残りの作業者を待たず、クライアントを 1 つも閉じない | 作業者の例外は backend のログに出して（`logger.exception` と同じ形）、残りの作業者を待ち、クライアントを閉じる。lifespan の外へは出さない（作業者は止まっているので、終了を失敗にしない） |
| 起動時に、クライアントを作る途中で例外が起きる（例：接続先の URL の設定が正しくない） | それまでに作ったクライアントを閉じない | それまでに作ったクライアントを閉じてから、例外を出す（起動の失敗。今と同じ） |

- 作り方：`contextlib.AsyncExitStack` を使う。クライアントを作るたびに `aclose` を積み、作業者を始める前に「作業者を止める」処理を積む（作業者を入れるリストを渡しておく。始める途中で例外が起きても、始めた分を止める）。積んだ逆の順に実行されるので、今と同じく **作業者を止めてからクライアントを閉じる**
- 作業者を止める処理：今と同じく、すべての作業者をキャンセルしてから、1 つずつ終わるのを待つ（`CancelledError` は捨てる。それ以外の例外は上のとおりログ。lifespan 自身がキャンセルされたときは「14.」の①）
- クライアントを閉じる順は、作った順の逆（voice → forma-runner → image-embedder → ComfyUI → Ollama）になる。互いに関係しないので、順は問わない
- `aclose` の例外を外へ出さない理由（実装中に分かったことで変更。2026-12-06）：はじめは「残りを閉じてから例外を外へ出す」としていた。しかし Python 3.13 の `AsyncExitStack` は、本体で例外が起きていないとき、最後に実行した後片付けの例外だけを出し、それより前の例外は `__context__` にも残さない（ログにも出ない）。どの例外も失わないよう、1 つずつログに出し、外へは出さない（作業者の例外と同じ扱い）。Uvicorn の「終了の失敗」のログは出なくなる
- `app.state` に置く名前（`ollama_http` など）と、作業者を始める条件は変えない

### テスト（`tests/test_lifespan.py`）

- 1 つのクライアントの `aclose` が例外を投げても、ほかの 4 つは閉じ、lifespan は例外を出さず、その例外がログに出る
- 作業者が例外で終わっていても、ほかの作業者は止まり、5 つのクライアントは閉じ、lifespan は例外を出さず、ログに出る
- クライアントを作る途中（例：forma-runner）で例外が起きると、それまでに作ったクライアント（Ollama・ComfyUI・image-embedder）は閉じ、その例外が出る
- 作業者を始める途中で例外が起きると、始めた作業者は止まり、5 つのクライアントは閉じ、その例外が出る（レビューの指摘で追加）
- 2 つのクライアントの `aclose` が例外を投げると、ほかの 3 つは閉じ、lifespan は例外を出さず、2 つの例外がどちらもログに出る（レビューの指摘で追加）
- 作業者を止めてからクライアントを閉じる（今の各作業者のテスト `test_lifespan_starts_and_stops_*` がそのまま通る）

## 12. フェーズ19（長いファイルの分割）での追加

> ステータス：決定（2026-12-07）

長いファイルを、動きを変えずに分ける（`feature/19-backend-split`）。frontend の分は `09_frontend_shared.md` の「4.」。

### ① `app/api/routes/admin_projects.py`（601 行）

- 後半の「プロジェクトで使えるもの」の API（LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリの許可。`/api/admin/projects/{id}/llm-models` など 10 本）を、`app/api/routes/admin_project_allowances.py`（新しいルーター）に移す
- `admin_projects.py` に残すもの：プロジェクトの一覧・作成・取得・変更、メンバーの一覧・追加・外す
- URL・タグ・権限の確認（管理者だけ）・レスポンスは変えない。`app/api/router.py` で `admin_projects` のすぐ後に登録し、OpenAPI の並びも変えない
- 両方で使う `_get_project_or_404`（プロジェクトがなければ 404）は、`admin_projects.py` で `get_project_or_404` に名前を変えて残し、`admin_project_allowances.py` から import する。移す API だけで使う関数（`_replace_allowed`・`_to_project_*` など）は一緒に移す

### ② `app/schemas/admin.py`（527 行）

- 節ごとに、次のファイルに分ける。型の名前（frontend の型の名前になる）は変えない

| ファイル | 中身 |
|---|---|
| `app/schemas/admin.py` | ユーザー、プロジェクト、メンバー（プロジェクトの名前・説明の長さの値を含む） |
| `app/schemas/admin_models.py` | LLM、画像生成モデル・LoRA（一覧と、プロジェクトの許可） |
| `app/schemas/admin_knowledge.py` | ナレッジ、文書、プロジェクトへの割り当て |
| `app/schemas/admin_image_libraries.py` | 画像ライブラリ、画像、プロジェクトへの割り当て |

- 複数のファイルで使う部品は、`app/schemas/validators.py` に移し、`_` を外した名前にする：変更のリクエストで省略できる項目の既定値 `omittable()`（中で使う `_drop_default` も一緒に移す）、パスの区切りの文字を拒む `reject_path_separators`（文書の名前・画像の名前で使う）
- `KNOWLEDGE_BASE_DESCRIPTION_MAX_LENGTH` は `admin_knowledge.py` に、`IMAGE_LIBRARY_DESCRIPTION_MAX_LENGTH` は `admin_image_libraries.py` に移す（それぞれの節だけで使う）
- 使う側（`app/api/routes/admin_*.py`・テスト）の import を、新しいファイルに直す（`admin.py` から書き出し直すことはしない）

### ③ `app/services/knowledge_bases.py`（456 行）・`app/services/image_libraries.py`（526 行）

- 文書・画像の部分を、それぞれ `app/services/knowledge_documents.py`・`app/services/library_images.py` に移す（一覧・取得・登録・削除・やり直し、画像のサムネイル・元の画像の取得（`get_thumbnail`・`get_original`・型 `ImageContent`）、文書の拡張子・画像の数の上限・名前の一意制約の名前、文書・画像だけで使う例外）
- 元のファイルに残すもの：ナレッジ・画像ライブラリの一覧・取得・作成・変更、プロジェクトへの割り当てと使えるかの判定（画像検索で使う `list_available_library_ready_images` も、使えるライブラリの判定なので残す）、両方で使う値と例外（移した側が import する）
- 使う側（API のルーター・サービス・テスト）の import を直す（元のファイルから書き出し直すことはしない）

### 確かめ方

- 今のテストが、import の直し以外は中身を変えずに通る（pytest・ruff・ruff format）
- `/api/openapi.json` が、分ける前と同じになる（パス・型の名前・並び）

## 13. フェーズ20（割り当てと作業者の共通化）での追加

> ステータス：決定（2026-12-07）

同じ形のコードを共通の処理にまとめる（`refactor/8-shared` の候補 14、`refactor/7` の B1・B8 で見送ったもの）。**動きは変えない**（リファクタリング。`feature/20-backend-shared`）。API・DB・操作ログ・ログの文言・ロックの取り方と順番は変えない。

### ① プロジェクトへの割り当ての置き換え

`knowledge_bases.replace_project_knowledge_bases` と `image_libraries.replace_project_image_libraries` は、テーブルと例外と操作ログの名前のほかは同じ。共通の処理を `app/services/project_assignments.py` の `replace_project_assignments` に置く。

- 受け取るもの：割り当てのテーブル（`ProjectKnowledgeBase`・`ProjectImageLibrary`）とその ID の列、割り当てるもののテーブル（`KnowledgeBase`・`ImageLibrary`）、主キーの制約の名前、存在しない・アーカイブ済みのときの例外を作る関数、操作ログの操作の名前
- 流れ（今と同じ）：プロジェクトの行を `FOR NO KEY UPDATE` でロック → 今の割り当てを読む → 新しく割り当てるものを ID の順に `FOR SHARE` でロックして確かめる（存在しない ID は小さい順、アーカイブ済みは名前の順） → 削除・追加 → 追加・削除があれば操作ログ → コミット（主キーの違反は `ConcurrentChangeError`）
- 各サービスの `replace_project_*` は、名前・引数・戻り値・例外を変えずに残し、共通の処理を呼ぶだけにする。例外のクラス（`KnowledgeBasesNotFoundError` など）と API での変換（`admin_project_allowances.py`）は変えない
- LLM・画像生成モデル・LoRA の許可は、外部サービス（Ollama・ComfyUI）で確かめる流れが違うので、まとめない

### ② 文書の埋め込みと画像の特徴の作業者

`embedding_worker.py` と `image_embedding_worker.py` は、状態（pending・processing・ready・error）の扱いが同じ。画像生成・効果音・ボイスの作業者の `generation_jobs.py` と同じ考え方で、共通の処理を `app/services/processing_jobs.py` に置く。

- 共通にするもの：processing を pending に戻す（起動したとき）、pending の行を ID の古い順に 1 件取り出して processing にする（`skip_locked`）、processing の行をロックする、error にする（`error_message` は列の長さで切る）、pending に戻す、error にできないときに pending に戻す流れ（`_record_error`）。この流れには、各作業者のモジュールの `_save_error`・`_return_to_pending` を引数で渡す（テストが作業者のモジュールの `_save_error` を差し替えて、pending に戻ることを確かめるため）
- 受け取るもの：テーブル（`Document`・`LibraryImage`）、`error_message` の長さ、取り出すときに読む列（画像は `undefer(LibraryImage.data)`）と取り出した値の作り方、ログに出す呼び方（「文書」・「画像」）
- 受け取り方（フェーズ21 の `feature/21-leftover-cleanup` でそろえた）：テーブル・`error_message` の長さ・取り出し方は `ProcessingKind` にまとめ、`reset_processing`・`claim_next`・`lock_processing`・`save_error`・`return_to_pending` はどれも `ProcessingKind` を受け取る。`record_error` が受け取る作業者の関数の引数は `save_row_error`・`return_row_to_pending`（同じモジュールの `save_error`・`return_to_pending` と名前が重ならないように）。2 つの作業者のファイルの関数は同じ順に並べる（戻す・取り出す・ロック・ready・error・pending に戻す・1 件の処理・error の記録・ループ。文書の `_embed_chunks` は 1 件の処理の前）
- 各作業者に残すもの：外部サービスを呼んで結果を保存する処理（`process_next_document`・`process_next_image`・`_save_ready`）、エラーの文言の決め方
- テストが差し替えている名前（`reset_processing_documents`・`reset_processing_images`・`process_next_document`・`process_next_image`・`_save_ready`・`_save_error`）は、各作業者のモジュールに残す（中身は共通の処理を呼ぶだけでよい）

### ③ 作業者のループ

5 つの作業者のループ（`run_embedding_worker`・`run_image_embedding_worker`、`generation_jobs.run_worker` を使う画像生成・効果音・ボイス）は、どれも「最初に 1 回だけ戻す処理 → 1 件ずつ処理 → 処理するものがない・エラーのときは待つ」で同じ。ループを `app/services/worker_loop.py` の `run_worker_loop` に置く。

- 受け取るもの：最初に 1 回だけ呼ぶ処理（戻した数を返す）、1 件を処理する処理（処理したら True）、ログを出すロガー（ロガーの名前も今と同じにする。文書・画像はそれぞれの作業者のモジュールのロガー、画像生成・効果音・ボイスは今までどおり `app.services.generation_jobs` のロガー（「7.」））、戻した数のログの文言、エラーのログの文言、待つ秒数
- ログの文言は今と同じにする（文書・画像：「処理中だった文書 %s 件を、埋め込みの待ちに戻しました」など、生成：「生成中だった%s %s 件を、中断として error にしました」など）
- `generation_jobs.run_worker` と `run_embedding_worker`・`run_image_embedding_worker` は、名前と引数を変えずに残し、`run_worker_loop` を呼ぶだけにする（`app/main.py` とテストが使うため）

### テスト

- 今のテスト（`test_project_knowledge_bases.py`・`test_project_image_libraries.py`・`test_embedding_worker.py`・`test_image_embedding_worker.py`・生成の作業者のテスト・`test_lifespan.py`）が、中身を変えずに通る
- 足すテスト：`tests/test_worker_loop.py`（最初の処理が失敗したら次の回にやり直す、処理するものがないときだけ待つ、例外のあとも続ける）。共通の割り当て・状態の処理は、2 つのサービスのテストで確かめる（同じことを確かめるテストは足さない）
- `04_backend_base.md` の「3.」のディレクトリ構成に `project_assignments.py`・`processing_jobs.py`・`worker_loop.py` を書き足す

## 14. フェーズ22（前から見送っていたものの対応）での追加

> ステータス：決定（2026-12-07）

前のフェーズから見送っていたもののうち、backend の 2 つを直す（`feature/22-leftover-fixes`）。

### ① 終了の処理の途中で、lifespan 自身がキャンセルされたとき（フェーズ15 の見送り）

「11.」の「作業者を止める処理」は、作業者を待つときの `CancelledError` をすべて捨てている。このため、作業者を待っている間に lifespan のタスク自身がキャンセルされても（Uvicorn の終了を急がせたときなど）、そのキャンセルを捨てて、終了が正常に終わったように見える。

| 場面 | 今の動き | 直したあと |
|---|---|---|
| 作業者を待つ `await worker` が `CancelledError` を投げ、lifespan のタスク自身はキャンセルされていない（`asyncio.current_task().cancelling()` が 0。作業者がキャンセルで終わった、ふつうの場合） | 捨てる | 今と同じく捨てる |
| 同じく `CancelledError` を投げ、lifespan のタスク自身がキャンセルされている（`cancelling()` が 1 以上） | 捨てて、終了が正常に終わったように見える | 覚えておき、残りの作業者も今までどおり待つ。すべて待ったあと、`CancelledError` を出し直す。クライアントを閉じる処理は、`AsyncExitStack` が今までどおり続ける（どれも閉じる）。lifespan の外へは `CancelledError` が出る |

- 後片付けは減らさない（残りの作業者を待ち、5 つのクライアントを閉じる）。キャンセルを外へ伝えることだけを足す
- すべての作業者を待ったあとにも、もう一度 `cancelling()` を見る（作業者が 2 回目のキャンセルを捕まえて正常に終わると `await worker` は例外を投げず、キャンセルを見落とすため。今の作業者にはキャンセルを捕まえるものはないが、念のため。`feature/22-leftover-fixes` のレビューで足した）
- キャンセルのログは出さない（キャンセルは失敗ではないため）
- クライアントを閉じている途中（`aclose`）に lifespan がキャンセルされたときは今のまま（`_close_client` は `Exception` だけを捕まえるので `CancelledError` は外へ出て、`AsyncExitStack` が残りのクライアントも閉じる）
- テスト（`tests/test_lifespan.py`）：作業者を待っている間に lifespan のタスクをキャンセルすると、ほかの作業者も待ち、5 つのクライアントは閉じ、lifespan のタスクはキャンセルで終わる。作業者がキャンセルで終わるだけのふつうの終了は、今のテスト（`test_lifespan_starts_and_stops_*` など）がそのまま通る

### ② ボイスの長さの丸め（フェーズ11 の見送り）

作業者は voice の `duration_sec` を `round(duration_sec, 1)` で小数第 1 位に丸めて `voice_generations.audio_seconds`（`numeric(5,1)`）に入れている。Python の `round` は偶数への丸めで、2 進数の誤差もあるため、ちょうど半分の値で DB の `numeric` の四捨五入と結果が違う（例：2.25 秒が 2.2 になる。2.15 秒は 2 進数で 2.149… なので 2.1 になる）。

- 直したあと：`Decimal(str(duration_sec))` を `ROUND_HALF_UP` で小数第 1 位にし（`quantize(Decimal("0.1"))`）、`float` にして入れる。`str` は人が読む短い表し方（`2.15` は `"2.15"`）なので、2 進数の誤差を受けずに四捨五入になる（2.25 → 2.3、2.15 → 2.2、2.24 → 2.2）
- 入れられる上限（9999.9。「10.」）は今と同じ。上限を超える値は今までどおり voice の応答を読むときに拒むので、丸めて 10000.0 になることはない
- 丸める関数は `voice_worker.py` に置く（ほかに使う所がないため）
- `28_api_voice.md` の「5.」の生成の情報の `audio_seconds` に「四捨五入」と書く
- テスト（`tests/test_voice_worker.py`）：2.25 → 2.3、2.15 → 2.2、2.24 → 2.2、今のテストの 4.2 はそのまま

## 15. フェーズ24（LLM のファイルからの取り込み）での追加

> ステータス：決定（2026-12-08）

API は `21_api_llm_chat.md` の「9.」（`feature/24-llm-import`）。

### 設定値

| 名前 | 内容 | 既定 |
|---|---|---|
| `LLM_IMPORT_DIR` | 取り込む GGUF を置くフォルダ（backend のコンテナの中のパス） | `/llm-import` |

### docker-compose.yml

- backend の `volumes` に `./data/llm-import:/llm-import:ro` を足す（読むだけ。元のファイルはアプリが消さない）。ホストのフォルダがなければ Docker が作る
- Ollama には何もマウントしない（ファイルは backend が API で送る。Ollama の中に写しができる）

### Ollama の呼び出し（`app/services/ollama.py` の `OllamaClient` に足す）

- 全部のモデルの名前（埋め込み専用も含む。同じ名前の確かめに使う）、blob があるかの確かめ（`HEAD`）、blob を送る（ファイルを少しずつ読んで送る。メモリに全部を読まない）、`create`、`delete`
- 送る・作るのタイムアウトは、次のデータまで 600 秒（そのほかは今の `OLLAMA_TIMEOUT`）
- 例外：接続できない・想定しない応答は今の `OllamaUnavailableError`。`create` の Ollama のエラーは新しい例外（Ollama のメッセージを持つ）、`delete` の 404 も新しい例外

### 置き場所

- ファイルの一覧・ハッシュの計算・取り込みの順番（ロック・同じ名前の確かめ・`completion` の確かめと取り消し）は `app/services/llm_imports.py`。ファイルの読み込みとハッシュはスレッドで行う（`asyncio.to_thread`）
- 取り込みのロックは backend のプロセスの中の `asyncio.Lock`（backend は 1 つのプロセスで動かしているため）。取れなければ待たずに 409
- API は今の `app/api/routes/admin_llm_models.py` に足す（取り込みの 2 つと削除）

### バックアップ

- `data/llm-import` はバックアップしない（取り込んだモデルは `ollama-data` に入り、今までどおり `-IncludeModels` で取れる。置いた元のファイルは消してよいもの）
