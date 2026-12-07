# 04. バックエンドの土台

> ステータス：決定（2026-11-13）

フェーズ2の最初の作業（`feature/2-backend-base`）で作る、FastAPI のひな形の仕様。
認証・ユーザー・プロジェクトの機能はこの作業の範囲外で、後続の作業（`feature/2-api-spec` 以降）で作る。
フェーズごとに足した決まり（ライブラリ・設定値・共通の処理の置き場所など）は `08_backend_additions.md`。

## 1. この作業の範囲

| 含める | 含めない |
|---|---|
| FastAPI のひな形とディレクトリ構成 | 認証・ユーザー・プロジェクトの API |
| Docker 化（`backend` サービスの追加） | テーブルの作成（最初のマイグレーションは `feature/2-auth` で作る） |
| 設定値の読み込み（環境変数） | Ollama・ComfyUI の呼び出し（フェーズ3以降） |
| DB 接続と Alembic の設定 | |
| ヘルスチェック API | |
| pytest・Ruff の設定と、最初のテスト | |

## 2. 使うもの・バージョン

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| ベースイメージ | `python` | `3.13.18-slim-trixie` | |
| パッケージ管理 | uv | 0.13.8 | `pyproject.toml` と `uv.lock` で依存関係を固定する |
| Web フレームワーク | FastAPI | 0.162.5 | |
| サーバー | Uvicorn | 0.54.0 | 開発中は `--reload` で起動する |
| 設定値の読み込み | pydantic-settings | 2.16.3 | |
| ORM | SQLAlchemy | 2.1.8 | 同期版で使う（下記） |
| DB ドライバ | psycopg（v3） | 3.3.9 | `psycopg[binary]` |
| マイグレーション | Alembic | 1.20.1 | |
| テスト | pytest | 9.2.0 | |
| テスト用 HTTP クライアント | ~~httpx 0.28.1~~ → httpx2 | 2.16.0 | FastAPI の `TestClient` が使う。フェーズ3で httpx2 に切り替え、本体の依存に移した（`08_backend_additions.md` の「2.」） |
| 静的チェック・整形 | Ruff | 0.17.5 | |

- pgvector の Python ライブラリは、RAG を作るフェーズ4で追加する
- テストを実行すると、Starlette から「`TestClient` で httpx を使うのは非推奨で、httpx2 を使うように」という警告が出る。テストは動くので、この作業では httpx 0.28.1 のままにする。httpx2 に切り替えるかは、Ollama を呼び出す HTTP クライアントを選ぶフェーズ3で一緒に決める
  - フェーズ3で httpx2 に切り替えると決めた（2026-11-14、`08_backend_additions.md` の「2.」）
- ComfyUI のコンテナは Python 3.12 だが、backend とは別のコンテナなので合わせる必要はない

### DB アクセスを同期版にする理由

- 利用者は2〜3人のモックで、同期版でも性能に問題がない
- FastAPI は同期の処理をスレッドで実行するので、DB の待ち時間で他のリクエストが止まることはない
- 非同期版に比べて、テストや Alembic の設定が簡単になる
- Ollama・ComfyUI の呼び出し（時間がかかる処理）は、フェーズ3以降で httpx2 の非同期版を使う（`08_backend_additions.md` の「2.」）

## 3. ディレクトリ構成

> `feature/2-auth`・`feature/2-user-project`・`refactor/2`・`feature/3-llm-models`・`feature/3-chat`・`refactor/3` で作ったファイル（2026-11-19）と、`feature/5-image-models` で作ったファイル（2026-11-20）を反映した。フェーズ10（効果音）で作ったファイルと `refactor/10` で足したファイル（2026-12-05）も反映した。フェーズ7〜9（画像検索・3D モデル）のファイルは、フェーズ14 で書き足した（2026-12-06）。この作業（`feature/2-backend-base`）で作ったのは、`health.py`・`test_health.py` までの土台

```
backend/
├── Dockerfile
├── pyproject.toml        # 依存関係、Ruff・pytest の設定
├── uv.lock
├── alembic.ini
├── alembic/
│   ├── env.py            # 接続先は設定値（DATABASE_URL）から読む
│   ├── script.py.mako
│   └── versions/         # マイグレーション（users・sessions、projects・project_members、project_llm_models、conversations・messages、knowledge_bases・documents、RAG の会話・message_sources、project_image_models・project_loras、image_generations・generated_images、audit_logs、messages のトークン数、
│                         #   projects の image_search_enabled・image_libraries・library_images・project_image_libraries、projects の model3d_enabled・model3d_items、
│                         #   projects の sound_enabled・sound_generations、sound_generations の seconds の小数化、projects の voice_enabled・voice_generations）
├── app/
│   ├── main.py           # FastAPI アプリの作成、ルーターの登録、起動時・終了時の処理（Ollama・ComfyUI・image-embedder・forma-runner・voice の HTTP クライアント）、Content-Type の確認
│   ├── core/
│   │   ├── config.py     # 設定値（環境変数から読む）
│   │   └── security.py   # パスワードのハッシュ化・照合、セッションの ID
│   ├── db/
│   │   ├── base.py       # モデルの基底クラス（DeclarativeBase）、制約の名前の付け方
│   │   ├── session.py    # エンジン、セッション、get_db（依存関係）
│   │   └── commit.py     # commit_or_raise（一意制約の違反を、指定した例外にしてコミットする）、
│   │                     #   flush_or_raise（同じ扱いでフラッシュする。作った行の ID を操作ログに入れてからコミットするとき）
│   ├── models/           # テーブルの定義（user.py、session.py、project.py（機能の名前 Feature・FEATURES もここ）、llm.py、chat.py、knowledge.py、image.py、audit.py、
│   │                     #   image_library.py（画像ライブラリ・ライブラリの画像・プロジェクトへの割り当て）、model3d.py（3D モデル）、
│   │                     #   sound.py（効果音の生成。`08_backend_additions.md` の「7.」）、voice.py（ボイスの生成。`08_backend_additions.md` の「8.」）、generation.py（画像生成と効果音の生成で共通の、状態・prompt_id と error_message の長さ・シードの最大値））
│   ├── schemas/          # リクエスト・レスポンスの型（auth.py、project.py、admin.py（ユーザー・プロジェクト・メンバー）・admin_models.py・admin_knowledge.py・admin_image_libraries.py（フェーズ19 で admin.py から分けた）、chat.py、rag.py、image.py、image_search.py、model3d.py、sound.py、voice.py、audit.py、usage.py、validators.py（NUL 文字の確認、省略できる項目の既定値 omittable、パスの区切りの確認）、
│   │                     #   query.py（一覧の問い合わせの期間・ID の確認。操作ログと利用量で共通））
│   ├── services/         # 業務の処理（auth.py、initial_admin.py、projects.py、admin_users.py、admin_projects.py、
│   │                     #   llm_models.py、conversations.py、ollama.py（Ollama の呼び出し。`08_backend_additions.md` の「2.」）、
│   │                     #   knowledge_bases.py（ナレッジ・割り当て）・knowledge_documents.py（文書。フェーズ19 で分けた）、chunking.py、embedding_worker.py（埋め込みの作業者。`08_backend_additions.md` の「3.」）、
│   │                     #   embedding.py（作業者と RAG の会話で共通の、埋め込みのモデルがないときの文言・次元の確認）、
│   │                     #   rag.py（ナレッジが使えるかの確認、チャンクの検索、システムプロンプト）、
│   │                     #   comfyui.py（ComfyUI の呼び出し。`08_backend_additions.md` の「4.」）、image_models.py（画像生成モデル・LoRA の許可）、
│   │                     #   image_generations.py（画像の生成・画像の取得）、image_worker.py（生成の作業者。`08_backend_additions.md` の「4.」）、
│   │                     #   image_workflow.py（ComfyUI のワークフローの組み立て）、
│   │                     #   generation_jobs.py（画像生成・効果音・ボイスの作業者で共通の、ComfyUI に依存しない処理。
│   │                     #   取り出し・完了と失敗の保存・中断・ループ。`08_backend_additions.md` の「7.」「8.」。refactor/11 で comfyui_jobs.py から分けた）、
│   │                     #   comfyui_jobs.py（画像生成と効果音の作業者で共通の、ComfyUI に送って待つ・取り消し・後片付けの流れ。`08_backend_additions.md` の「7.」）、
│   │                     #   generations.py（画像生成・効果音・ボイスの生成で共通の、1人 3 件の上限と例外）、
│   │                     #   sound_generations.py（効果音の生成・音の取得）、sound_worker.py（効果音の作業者）、
│   │                     #   sound_workflow.py（効果音のワークフローの組み立て）、
│   │                     #   image_embedder.py（image-embedder の呼び出し。`08_backend_additions.md` の「5.」）、forma_runner.py（forma-runner の呼び出し。`08_backend_additions.md` の「6.」）、
│   │                     #   image_libraries.py（画像ライブラリ・割り当ての管理、利用者の画像の一覧）・library_images.py（画像の管理。フェーズ19 で分けた）、image_files.py（画像の大きさと形式の確認）、
│   │                     #   image_embedding_worker.py（画像の特徴を作る作業者。`08_backend_additions.md` の「5.」）、image_search.py（画像検索・ライブラリの画像の取得）、
│   │                     #   model3d_items.py（3D モデルの保存・一覧・名前の変更・削除）、
│   │                     #   voice_client.py（voice の呼び出し。`08_backend_additions.md` の「8.」）、voice_generations.py（ボイスの生成・音の取得）、
│   │                     #   voice_worker.py（ボイスの作業者）、
│   │                     #   http_service.py（外部サービスのクライアントで共通の、応答の確かめ。`08_backend_additions.md` の「9.」）、
│   │                     #   project_assignments.py（ナレッジ・画像ライブラリの割り当ての置き換えで共通の処理。`08_backend_additions.md` の「13.」）、
│   │                     #   processing_jobs.py（文書の埋め込みと画像の特徴の作業者で共通の、状態の扱い。`08_backend_additions.md` の「13.」）、
│   │                     #   worker_loop.py（5 つの作業者で共通のループ。`08_backend_additions.md` の「13.」）、
│   │                     #   audit.py（操作ログの記録）、usage.py（利用量の集計）。24_api_usage_audit.md の「7.」）
│   └── api/
│       ├── router.py     # /api 配下のルーターをまとめる
│       ├── deps.py       # get_current_user・require_admin・get_my_project（参加しているプロジェクト）・get_ollama_client・get_comfyui_client・get_image_embedder_client・get_forma_runner_client・get_voice_client、
│       │                 #   管理者のルーターを作る admin_router
│       ├── errors.py     # API のエラーの文言（detail。ユーザー・プロジェクト・メンバー、LLM の管理・会話、ナレッジ・文書、画像生成モデル・LoRA の管理、画像生成、画像ライブラリ・画像検索、3D モデル、効果音、ボイス）
│       ├── external_service.py  # API から外部サービスを呼ぶときの共通の処理（call_service_or_503：呼ぶ前にトランザクションを終え、503 に変える。`08_backend_additions.md` の「2.」「9.」）
│       ├── ollama.py     # API から Ollama を呼ぶときの共通の処理（call_ollama_or_503。503 への変換。`08_backend_additions.md` の「2.」）
│       ├── comfyui.py    # API から ComfyUI を呼ぶときの共通の処理（call_comfyui_or_503。503 への変換。`08_backend_additions.md` の「4.」）、効果音のモデルを除いた画像生成モデルの一覧（list_image_checkpoints）
│       ├── image_embedder.py  # API から image-embedder を呼ぶときの共通の処理（call_image_embedder_or_503。503・400 への変換。`08_backend_additions.md` の「5.」）
│       ├── forma_runner.py    # API から forma-runner を呼ぶときの共通の処理（call_forma_runner_or_503。503・400 への変換。`08_backend_additions.md` の「6.」）
│       ├── voice.py      # API から voice を呼ぶときの共通の処理（call_voice_or_503。503 への変換。`08_backend_additions.md` の「8.」）
│       ├── library_images.py  # ライブラリの画像（サムネイル・元の画像）の返し方（管理者の API と画像検索の API で共通）
│       ├── file_responses.py  # ファイル（生成画像・ライブラリの画像・3D モデル）のバイト列を返す API で共通の値
│       ├── conversation_stream.py  # メッセージの送信の応答（NDJSON のストリーミング、応答の保存、作成中の会話の登録）。
│       │                 #   チャットと RAG で共通の流れ（StreamReply・start_reply・ConversationStreamResponse）
│       ├── chat_stream.py  # チャットの送信の応答（ChatReply：会話の履歴だけを送る）
│       ├── rag_stream.py   # RAG の送信の応答（RagReply：質問の埋め込み・検索・sources の行・根拠の保存）
│       ├── conversation_common.py  # チャットと RAG で共通の会話の 404 とモデルの確認（400）、送信の API の 200 の説明
│       └── routes/
│           ├── health.py
│           ├── auth.py            # /api/auth/...
│           ├── projects.py        # /api/projects/...
│           ├── conversations.py   # /api/projects/{id}/conversations...（kind が chat の会話だけ）
│           ├── rag_conversations.py  # /api/projects/{id}/rag/conversations...
│           ├── image_generations.py  # /api/projects/{id}/image-generations...・/api/projects/{id}/generated-images/{image_id}
│           ├── image_search.py    # /api/projects/{id}/image-search・library-images/{image_id}/...・image-libraries/{library_id}/images（25_api_image_search.md）
│           ├── model3d.py         # /api/projects/{id}/model3d-items...・model3d-guide（3D モデル。26_api_model3d.md）
│           ├── sound.py           # /api/projects/{id}/sound-generations...（効果音。27_api_sound.md）
│           ├── voice.py           # /api/projects/{id}/voices・/api/projects/{id}/voice-generations...（ボイス。28_api_voice.md）
│           ├── admin_users.py     # /api/admin/users...
│           ├── admin_projects.py  # /api/admin/projects...（プロジェクトとメンバー）
│           ├── admin_project_allowances.py  # /api/admin/projects/{id}/...（プロジェクトで許可する LLM・画像生成モデル・LoRA、割り当てるナレッジ・画像ライブラリ。フェーズ19 で admin_projects.py から分けた）
│           ├── admin_llm_models.py  # /api/admin/llm-models
│           ├── admin_image_models.py  # /api/admin/image-models・/api/admin/loras
│           ├── admin_knowledge_bases.py  # /api/admin/knowledge-bases...（ナレッジと文書）
│           ├── admin_image_libraries.py  # /api/admin/image-libraries...（画像ライブラリと画像）
│           ├── admin_audit_logs.py  # /api/admin/audit-logs...（操作ログ）
│           └── admin_usage.py     # /api/admin/usage（利用量。自分の利用量 /api/auth/me/usage は auth.py）
└── tests/
    ├── conftest.py       # テスト用 DB の準備、TestClient、データを作るフィクスチャ・関数（会話を含む）、共通の定数・admin フィクスチャ、
    │                     #   Ollama・ComfyUI・voice を偽物に差し替える fake_ollama・fake_comfyui・fake_voice フィクスチャ、送信のテスト（チャット・RAG）で共通の
    │                     #   member・session_token フィクスチャと saved_messages・add_message
    ├── fake_ollama.py    # Ollama の偽物（21_api_llm_chat.md の「7.」）
    ├── fake_comfyui.py   # ComfyUI の偽物（23_api_image.md の「9.」）
    ├── fake_voice.py     # voice の偽物（28_api_voice.md の「9.」）
    ├── fake_image_embedder.py  # image-embedder の偽物（25_api_image_search.md）
    ├── fake_forma_runner.py    # forma-runner の偽物（26_api_model3d.md）
    ├── http_errors.py    # 接続の失敗でない httpx2 の例外を起こす MockTransport の応答（`08_backend_additions.md` の「9.」）
    ├── vectors.py        # テストで使う、長さ 1 のベクトル（unit_vector。Ollama・image-embedder の偽物とテストで共通）
    ├── test_health.py
    ├── test_external_service.py・test_http_service.py
    ├── test_image_embedder_client.py・test_forma_runner_client.py
    ├── test_auth.py・test_csrf.py・test_initial_admin.py・test_db_commit.py
    ├── test_projects.py・test_admin_users.py・test_admin_projects.py
    ├── test_admin_llm_models.py・test_ollama_client.py・test_conversations.py・test_chat_messages.py
    ├── test_chunking.py・test_admin_knowledge_bases.py・test_project_knowledge_bases.py・test_embedding_worker.py
    ├── test_admin_image_models.py・test_comfyui_client.py・test_image_generations.py・test_image_worker.py・test_image_workflow.py
    ├── test_sound_generations.py・test_sound_worker.py・test_sound_workflow.py
    ├── test_voice_client.py・test_voice_generations.py・test_voice_worker.py
    ├── test_admin_image_libraries.py・test_project_image_libraries.py・test_image_embedding_worker.py・test_image_search.py
    ├── test_model3d_items.py
    ├── test_worker_loop.py  # 作業者のループ（`08_backend_additions.md` の「13.」の③）
    ├── streaming.py      # ストリーミングの API を呼ぶテストの道具（AsgiCall・parse_lines。チャットと RAG で共通）
    ├── test_rag_conversations.py
    └── test_audit_logs.py・test_usage.py
```

- API はすべて `/api` から始まるパスにする（frontend からの転送先を分けやすくするため）
- 同時のリクエストに備えた一意制約の違反の扱いは `db/commit.py` の `commit_or_raise` を使う（作った行の ID を操作ログに入れるため、コミットの前にフラッシュするときは `flush_or_raise`）。管理者の API のルーターは `deps.py` の `admin_router` で作る（`require_admin` と 401・403 の説明をまとめて付ける）
- 参加しているプロジェクトを使う API（`/api/projects/{project_id}/...`）は、`deps.py` の `MyProject`（`get_my_project`。参加していない・アーカイブされたプロジェクトは 404）でプロジェクトを受け取る。機能が有効かの確認（403）は、そのうえに `deps.py` の `feature_project` で機能ごとの依存関係を作る（例：会話の API の `ChatProject = Annotated[Project, Depends(feature_project("chat"))]`）

## 4. 設定値

`app/core/config.py` で環境変数から読む。docker-compose.yml で `backend` サービスに渡す。

| 環境変数 | 内容 | 値の例 |
|---|---|---|
| `DATABASE_URL` | DB の接続先 | `postgresql+psycopg://studio:change-me@db:5432/studio` |
| `TEST_DATABASE_URL` | テスト用 DB の接続先 | `postgresql+psycopg://studio:change-me@db:5432/studio_test` |
| `APP_ENV` | 実行環境（`development` / `test`） | `development` |

- `DATABASE_URL` と `TEST_DATABASE_URL` は、docker-compose.yml で `POSTGRES_USER` などから組み立てるので、`.env` に追加する項目は `BACKEND_PORT`（ホストに公開するポート、既定 8000）だけ
  - frontend の作業（`05_frontend_base.md`）と同時に進めるため、`.env.example` の `FRONTEND_PORT` と、docker-compose.yml 先頭のコメントは、両方の作業で同じ内容を先に入れる（マージ時の競合を避けるため）
- 認証で使う設定値は、`feature/2-auth` で追加した（「9. 認証の作業（`feature/2-auth`）での追加」）
- `APP_ENV` が `test` のときは、`TEST_DATABASE_URL` に接続する。それ以外は `DATABASE_URL` に接続する
  - pytest は `tests/conftest.py` の先頭で `APP_ENV=test` に切り替える。`docker compose exec backend pytest` では `APP_ENV=development` が渡されるため、切り替えないとテストが開発用 DB に接続してしまう

## 5. API

| メソッド | パス | 内容 | 認証 |
|---|---|---|---|
| GET | `/api/health` | アプリと DB の状態を返す | 不要 |

レスポンスの例：

```json
{ "status": "ok", "db": "ok" }
```

- DB に `SELECT 1` を実行し、失敗したら `db` を `"error"`、`status` を `"error"` にして、HTTP ステータス 503 を返す
- FastAPI の API ドキュメント（`/docs`）は、開発中は表示する。パスは `/api/docs` にする
  - 本番環境は当面作らないため、`APP_ENV` による表示の切り替えは入れない（常に表示する）
  - ReDoc は表示しない。OpenAPI の定義は `/api/openapi.json` に置く

## 6. Docker

### Dockerfile

- ベースイメージに uv をコピーし、`uv sync --frozen` で依存関係をインストールする
- 仮想環境はソースとは別の場所（`/opt/venv`）に作る。ソースをマウントしても仮想環境が上書きされないようにするため
- 起動コマンド：`uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload`

### docker-compose.yml に追加する内容

```yaml
  backend:
    build: ./backend
    image: local-ai-studio/backend:dev
    restart: unless-stopped
    environment:
      APP_ENV: development
      DATABASE_URL: postgresql+psycopg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}
      TEST_DATABASE_URL: postgresql+psycopg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}_test
      # Windows のフォルダをマウントすると変更の通知が届かないため、ポーリングで変更を検知する
      WATCHFILES_FORCE_POLLING: "true"
    volumes:
      - ./backend:/app
    ports:
      - "${BACKEND_PORT:-8000}:8000"
    depends_on:
      db:
        condition: service_healthy
```

- ollama・comfyui への依存（`depends_on`）は、呼び出しを実装するフェーズで追加する

## 7. テスト

- テストは `docker compose exec backend pytest` で実行する
- テストは開発用とは別の DB（`studio_test`）を使う。DB がなければ、`conftest.py` が作成する
  - DB の初期化 SQL（`docker/db/init`）は、DB を最初に作ったときにしか実行されないため、既存の環境でも動くようにテスト側で作る
  - テスト用 DB にも pgvector の拡張機能を有効にする
- テストの開始時に `alembic upgrade head` を実行し、テスト用 DB を最新の状態にする
- この作業で書くテスト
  - `/api/health` が 200 と `{"status": "ok", "db": "ok"}` を返す
  - DB に接続できないときに 503 を返す（DB のセッションを差し替えて確認する）

### 静的チェック

- `docker compose exec backend ruff check .` と `ruff format --check .` が通ること
- Ruff のルール：`E`、`F`、`I`（import の並び順）、`B`、`UP`。1行の長さは 100 文字

## 8. 完了の条件

1. `docker compose up -d --build` で backend が起動し、http://localhost:8000/api/health が `{"status": "ok", "db": "ok"}` を返す
2. http://localhost:8000/api/docs で API ドキュメントが表示される
3. `docker compose exec backend alembic upgrade head` がエラーなく終わる
4. pytest と Ruff のチェックがすべて通る
5. ソースを変更すると、自動で再読み込みされる
6. README.md に backend の起動・テストの手順を追記する
