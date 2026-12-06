# 04. バックエンドの土台

> ステータス：決定（2026-11-13）

フェーズ2の最初の作業（`feature/2-backend-base`）で作る、FastAPI のひな形の仕様。
認証・ユーザー・プロジェクトの機能はこの作業の範囲外で、後続の作業（`feature/2-api-spec` 以降）で作る。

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
| テスト用 HTTP クライアント | ~~httpx 0.28.1~~ → httpx2 | 2.16.0 | FastAPI の `TestClient` が使う。フェーズ3で httpx2 に切り替え、本体の依存に移した（「10.」） |
| 静的チェック・整形 | Ruff | 0.17.5 | |

- pgvector の Python ライブラリは、RAG を作るフェーズ4で追加する
- テストを実行すると、Starlette から「`TestClient` で httpx を使うのは非推奨で、httpx2 を使うように」という警告が出る。テストは動くので、この作業では httpx 0.28.1 のままにする。httpx2 に切り替えるかは、Ollama を呼び出す HTTP クライアントを選ぶフェーズ3で一緒に決める
  - フェーズ3で httpx2 に切り替えると決めた（2026-11-14、「10.」）
- ComfyUI のコンテナは Python 3.12 だが、backend とは別のコンテナなので合わせる必要はない

### DB アクセスを同期版にする理由

- 利用者は2〜3人のモックで、同期版でも性能に問題がない
- FastAPI は同期の処理をスレッドで実行するので、DB の待ち時間で他のリクエストが止まることはない
- 非同期版に比べて、テストや Alembic の設定が簡単になる
- Ollama・ComfyUI の呼び出し（時間がかかる処理）は、フェーズ3以降で httpx2 の非同期版を使う（「10.」）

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
│   │                     #   sound.py（効果音の生成。「15.」）、voice.py（ボイスの生成。「16.」）、generation.py（画像生成と効果音の生成で共通の、状態・prompt_id と error_message の長さ・シードの最大値））
│   ├── schemas/          # リクエスト・レスポンスの型（auth.py、project.py、admin.py（ユーザー・プロジェクト・メンバー）・admin_models.py・admin_knowledge.py・admin_image_libraries.py（フェーズ19 で admin.py から分けた）、chat.py、rag.py、image.py、image_search.py、model3d.py、sound.py、voice.py、audit.py、usage.py、validators.py（NUL 文字の確認、省略できる項目の既定値 omittable、パスの区切りの確認）、
│   │                     #   query.py（一覧の問い合わせの期間・ID の確認。操作ログと利用量で共通））
│   ├── services/         # 業務の処理（auth.py、initial_admin.py、projects.py、admin_users.py、admin_projects.py、
│   │                     #   llm_models.py、conversations.py、ollama.py（Ollama の呼び出し。「10.」）、
│   │                     #   knowledge_bases.py（ナレッジ・割り当て）・knowledge_documents.py（文書。フェーズ19 で分けた）、chunking.py、embedding_worker.py（埋め込みの作業者。「11.」）、
│   │                     #   embedding.py（作業者と RAG の会話で共通の、埋め込みのモデルがないときの文言・次元の確認）、
│   │                     #   rag.py（ナレッジが使えるかの確認、チャンクの検索、システムプロンプト）、
│   │                     #   comfyui.py（ComfyUI の呼び出し。「12.」）、image_models.py（画像生成モデル・LoRA の許可）、
│   │                     #   image_generations.py（画像の生成・画像の取得）、image_worker.py（生成の作業者。「12.」）、
│   │                     #   image_workflow.py（ComfyUI のワークフローの組み立て）、
│   │                     #   generation_jobs.py（画像生成・効果音・ボイスの作業者で共通の、ComfyUI に依存しない処理。
│   │                     #   取り出し・完了と失敗の保存・中断・ループ。「15.」「16.」。refactor/11 で comfyui_jobs.py から分けた）、
│   │                     #   comfyui_jobs.py（画像生成と効果音の作業者で共通の、ComfyUI に送って待つ・取り消し・後片付けの流れ。「15.」）、
│   │                     #   generations.py（画像生成・効果音・ボイスの生成で共通の、1人 3 件の上限と例外）、
│   │                     #   sound_generations.py（効果音の生成・音の取得）、sound_worker.py（効果音の作業者）、
│   │                     #   sound_workflow.py（効果音のワークフローの組み立て）、
│   │                     #   image_embedder.py（image-embedder の呼び出し。「13.」）、forma_runner.py（forma-runner の呼び出し。「14.」）、
│   │                     #   image_libraries.py（画像ライブラリ・割り当ての管理、利用者の画像の一覧）・library_images.py（画像の管理。フェーズ19 で分けた）、image_files.py（画像の大きさと形式の確認）、
│   │                     #   image_embedding_worker.py（画像の特徴を作る作業者。「13.」）、image_search.py（画像検索・ライブラリの画像の取得）、
│   │                     #   model3d_items.py（3D モデルの保存・一覧・名前の変更・削除）、
│   │                     #   voice_client.py（voice の呼び出し。「16.」）、voice_generations.py（ボイスの生成・音の取得）、
│   │                     #   voice_worker.py（ボイスの作業者）、
│   │                     #   http_service.py（外部サービスのクライアントで共通の、応答の確かめ。「17.」）、
│   │                     #   audit.py（操作ログの記録）、usage.py（利用量の集計）。24_api_usage_audit.md の「7.」）
│   └── api/
│       ├── router.py     # /api 配下のルーターをまとめる
│       ├── deps.py       # get_current_user・require_admin・get_my_project（参加しているプロジェクト）・get_ollama_client・get_comfyui_client・get_image_embedder_client・get_forma_runner_client・get_voice_client、
│       │                 #   管理者のルーターを作る admin_router
│       ├── errors.py     # API のエラーの文言（detail。ユーザー・プロジェクト・メンバー、LLM の管理・会話、ナレッジ・文書、画像生成モデル・LoRA の管理、画像生成、画像ライブラリ・画像検索、3D モデル、効果音、ボイス）
│       ├── external_service.py  # API から外部サービスを呼ぶときの共通の処理（call_service_or_503：呼ぶ前にトランザクションを終え、503 に変える。「10.」「17.」）
│       ├── ollama.py     # API から Ollama を呼ぶときの共通の処理（call_ollama_or_503。503 への変換。「10.」）
│       ├── comfyui.py    # API から ComfyUI を呼ぶときの共通の処理（call_comfyui_or_503。503 への変換。「12.」）、効果音のモデルを除いた画像生成モデルの一覧（list_image_checkpoints）
│       ├── image_embedder.py  # API から image-embedder を呼ぶときの共通の処理（call_image_embedder_or_503。503・400 への変換。「13.」）
│       ├── forma_runner.py    # API から forma-runner を呼ぶときの共通の処理（call_forma_runner_or_503。503・400 への変換。「14.」）
│       ├── voice.py      # API から voice を呼ぶときの共通の処理（call_voice_or_503。503 への変換。「16.」）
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
    ├── http_errors.py    # 接続の失敗でない httpx2 の例外を起こす MockTransport の応答（「17.」）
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

## 9. 認証の作業（`feature/2-auth`）での追加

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

## 10. フェーズ3（チャット）での追加

> ステータス：決定（2026-11-14）

API の仕様は `21_api_llm_chat.md`、テーブルは `31_data_llm_chat.md` を参照。

### HTTP クライアントを httpx2 に切り替える

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| HTTP クライアント | httpx2 | 2.16.0（2026-10-21 公開） | httpx の後継。Pydantic が保守し、API は httpx と同じ。Ollama の呼び出し（`AsyncClient`）と、テストの `TestClient` の両方で使う |

- httpx2 は、Ollama の呼び出しで使うため、`dev` ではなく本体の依存（`dependencies`）に入れる
- `dev` の httpx 0.28.1 は外す。Starlette の `TestClient` は httpx2 があればそれを使うため、「2.」の非推奨の警告が出なくなる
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

- DB は同期版のまま使う（「2.」）。ストリーミングの API は `async` で書き、DB の読み書き（ユーザーのメッセージ・応答の保存）は、その時だけ新しい DB のセッションを開いて、スレッドで実行する（`run_in_threadpool`）
  - ストリーミングの間、DB のセッション（接続）を持ち続けないようにするため

## 11. フェーズ4（RAG）での追加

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
- DB の読み書きは、チャットと同じく、その時だけ新しい DB のセッションを開いてスレッドで実行する（「10.」の「DB との組み合わせ」）
- Uvicorn は1プロセスで動かすため、作業者は1つだけになる

## 12. フェーズ5（画像生成）での追加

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
- DB の読み書きは、チャット・埋め込みの作業者と同じく、その時だけ新しい DB のセッションを開いてスレッドで実行する（「10.」の「DB との組み合わせ」）
- 画像の取得の API は、DB から読んだバイト列を `Response`（`media_type="image/png"`）で返す

## 13. フェーズ7（画像検索）での追加

> ステータス：たたき台（2026-11-25。image-embedder は `feature/7-image-embedder` の実装に合わせて更新）

API の仕様は `25_api_image_search.md`、テーブルは `35_data_image_search.md`、コンテナは `01_architecture.md` を参照。

### backend に追加するライブラリ

なし。`image-embedder` の呼び出しは httpx2 で行う。画像の形式はバイト列の先頭で確かめ、読み込み・サムネイルは `image-embedder` が行うため、backend には Pillow を入れない（「12.」と同じ）。base64 は Python の標準ライブラリ（`base64.b64decode(..., validate=True)`）で戻す。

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

## 14. フェーズ9（3D モデル）での追加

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

## 15. フェーズ10（効果音）での追加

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

- 効果音の作業者は `app/services/sound_worker.py`。画像生成の作業者（`image_worker.py`）とは別の asyncio のタスクとして、lifespan で始めて終了時に止める（「12.」と同じ）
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

## 16. フェーズ11（ボイス）での追加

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

## 17. フェーズ13（backend の整理）での追加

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

- API から呼ぶとき：`app/api/external_service.py` の `call_service_or_503`（呼ぶ前に DB のトランザクションを終え（「10.」）、接続できない・想定しない応答を 503 に変える。想定しない応答は、サービスごとのファイルのロガーに出す）。サービスごとの `call_ollama_or_503`・`call_comfyui_or_503`・`call_image_embedder_or_503`・`call_forma_runner_or_503`・`call_voice_or_503`（`app/api/<サービス>.py`）がこれを使い、400 への変換（image-embedder・forma-runner）はそれぞれで行う
- クライアントの応答の確かめ：`app/services/http_service.py`（エラーの応答・JSON・400 の `{code, message}` の detail・base64・整数・有限の数・埋め込みの値（float32 に入るか・すべて 0 でないか。「18.」）の確かめ）。投げる例外は、サービスごとの想定しない応答の例外を引数で渡す。送信の例外の変換（上の表）は、サービスごとの区別がある所（Ollama・ComfyUI の一覧、voice）は各クライアントに置き、ほかは `http_service.py` の `map_send_errors` を使う（フェーズ14 の `refactor/14` から。「18.」の最後）

## 18. フェーズ14（外部サービスの応答の数の確かめ）での追加

> ステータス：決定（2026-12-06）

フェーズ13 で見つけた、外部サービスの応答の数の確かめの漏れを直す（`feature/14-number-check`）。

### 直すこと

| 対象 | 今の動き | 直したあと |
|---|---|---|
| `http_service.py` の `parse_finite_number`（forma-runner の寸法、image-embedder の特徴、voice の長さで使う） | float に入らないほど大きい整数（例：`1` の後ろに `0` が 400 個）だと、`float()` が `OverflowError` を投げる。サービスの例外に変わらず、API では 500、作業者では「想定しない例外」になる | `OverflowError` も、引数で渡したサービスの想定しない応答の例外にする（API では 503、作業者ではサービスごとの「想定しない応答」の扱い。「17.」と同じ） |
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

- 「3.」のディレクトリ構成に、フェーズ7（画像検索）・フェーズ9（3D モデル）で作ったファイルを書き足す（models・schemas・services・api・routes・tests・マイグレーション）

### Ollama のすべて 0 の埋め込み（`feature/14-zero-embedding`）

> ステータス：決定（2026-12-06）

| 今の動き | 直したあと |
|---|---|
| Ollama の埋め込みが float32 に丸めるとすべて 0（`[0, 0, ...]`・`[1e-50, ...]`）でも受け取る。コサイン距離が NaN になるため、文書のチャンクなら検索でいつも最後に並び、RAG の質問なら距離で並べられず、関係のないチャンクを ID の順に根拠として使う。どちらもエラーにならないので気づけない | `_to_vector` で、float32 に丸めた値（`round_to_float32`）がすべて 0 なら `OllamaEmbedError` にする（image-embedder の特徴と同じ決まり。`25_api_image_search.md` の「2.」）。作業者は「埋め込みを作れませんでした」、RAG の送信は応答の失敗（`22_api_rag.md` の「4.」「6.」の今の扱い） |

- テスト：`[0, 0]`・`[0.0, -0.0]`・`[1e-50, 1e-50]` は `OllamaEmbedError`。1 つでも float32 で 0 でない値（例：`[0, 1e-45]`）があれば受け取る

### 送信の例外の変換の共通化（`refactor/14`）

> ステータス：決定（2026-12-06）

「17.」の表の分け方（`TransportError` は接続できない、それ以外の `HTTPError` は想定しない応答）を、`app/services/http_service.py` の共通の処理にして、サービスごとの区別のない所で使う。動きは変えない（リファクタリング）。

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

## 19. フェーズ15（終了時の後片付け）での追加

> ステータス：決定（2026-12-06）

`app/main.py` の lifespan の終了時の処理を、途中で例外が起きても残りの後片付けを続けるようにする（`feature/15-lifespan-close`）。

### 今の動きと直したあと

| 場面 | 今の動き | 直したあと |
|---|---|---|
| 終了時に、5 つの HTTP クライアント（Ollama・ComfyUI・image-embedder・forma-runner・voice）の `aclose` のどれかが例外を投げる | 後ろのクライアントを閉じない | 例外は backend のログに出して（`logger.exception` と同じ形）、残りのクライアントも閉じる。lifespan の外へは出さない（下の「aclose の例外を外へ出さない理由」） |
| 作業者がキャンセルより前に例外で終わっていた（作業者は `Exception` を捕まえて続けるので、ふつうは起きない） | `await worker` がその例外を投げ、残りの作業者を待たず、クライアントを 1 つも閉じない | 作業者の例外は backend のログに出して（`logger.exception` と同じ形）、残りの作業者を待ち、クライアントを閉じる。lifespan の外へは出さない（作業者は止まっているので、終了を失敗にしない） |
| 起動時に、クライアントを作る途中で例外が起きる（例：接続先の URL の設定が正しくない） | それまでに作ったクライアントを閉じない | それまでに作ったクライアントを閉じてから、例外を出す（起動の失敗。今と同じ） |

- 作り方：`contextlib.AsyncExitStack` を使う。クライアントを作るたびに `aclose` を積み、作業者を始める前に「作業者を止める」処理を積む（作業者を入れるリストを渡しておく。始める途中で例外が起きても、始めた分を止める）。積んだ逆の順に実行されるので、今と同じく **作業者を止めてからクライアントを閉じる**
- 作業者を止める処理：今と同じく、すべての作業者をキャンセルしてから、1 つずつ終わるのを待つ（`CancelledError` は捨てる。それ以外の例外は上のとおりログ）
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

## 20. フェーズ19（長いファイルの分割）での追加

> ステータス：決定（2026-12-07）

長いファイルを、動きを変えずに分ける（`feature/19-backend-split`）。frontend の分は `06_frontend_architecture.md` の「12.」。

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
