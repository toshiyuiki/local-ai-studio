# ローカルAIスタジオ

社内向けのローカル生成AI環境（モック）。チャット、画像生成、RAG、画像検索、3D モデル、効果音、ボイス、モデル管理を、プロジェクト単位・ユーザー単位で利用する。

仕様は [docs/AGENTS.md](docs/AGENTS.md) と [docs/specs/](docs/specs/) を参照。運用（起動・停止、ユーザーの管理、モデルの追加、バックアップ、障害時の対応、運用ルール）は [docs/operations.md](docs/operations.md) を参照。

## できること

| 機能 | 内容 |
|---|---|
| チャット | Ollama の LLM と会話する。回答は少しずつ表示され、途中で止められる。会話の履歴は日付ごとに分けて右のカラムに出す |
| RAG チャット | 管理者が登録した文書（txt・md）を検索し、根拠の文書を添えて回答する |
| 画像生成 | ComfyUI（Stable Diffusion 1.5・LoRA）で画像を作る。生成は裏で順に進み、一覧に状態と経過時間を出す |
| 画像検索 | 1 枚の画像から、画像ライブラリの中の同じキャラクター・似た画像を探す（CLIP・DINOv2）。画像ライブラリの中身も一覧で見られる |
| 3D モデル | 外部の LLM に書いてもらった台本（Forma）から 3D モデルを作る。画面で回して確かめ、GLB・STL でダウンロードできる |
| 効果音 | 英語の説明から、0.1〜10 秒の効果音を ComfyUI（Stable Audio Open 1.0）で作る。生成は裏で順に進み、一覧で再生・FLAC でダウンロードできる |
| ボイス | 日本語の文章（300 文字まで）を、声・スタイル・速さ・強さ・高さを選んで読み上げる（Style-Bert-VITS2）。生成は裏で順に進み、一覧で再生・FLAC でダウンロードできる |
| プロジェクト | ユーザーはプロジェクトを選んで作業し、プロジェクトで許可された機能・モデル・ナレッジ・LoRA・画像ライブラリだけを使える |
| 管理 | ユーザー・プロジェクト・モデル・ナレッジ・画像ライブラリの管理、利用状況（トークン数）、操作ログ |
| 画面 | 暗いテーマと明るいテーマ（ユーザーメニューで「OS に合わせる・暗い・明るい」を選ぶ） |

## 画面

### チャット

メッセージを送ると、回答が少しずつ表示される（モデルの読み込みを待つ間は早送りしている）。

![チャットで送信し、回答が少しずつ表示される様子](docs/images/chat.gif)

### 画像生成

プロンプトと LoRA を選んで生成し、一覧に画像が出るまで（生成を待つ間は 10 倍の早送り。CPU だけで 1 枚 1 分ほど）。

![画像生成で、生成中から完了して画像が表示される様子](docs/images/image-generation.gif)

### 3D モデル

外部の LLM に書いてもらった台本を貼り付けて「作る」を押すと、3D 表示とプレビューが出る。マウスで回して確かめ、GLB・STL でダウンロードできる（早送りなし。この形は 1 秒ほどでできる）。

![3D モデルで、台本を貼り付けて作り、3D 表示を回す様子](docs/images/model3d.gif)

## 必要なもの

- Windows 11 + Docker Desktop（WSL2 バックエンド）
- 空きディスク容量：約16GB（Docker イメージとモデル。モデルだけで約10GB）
- GPU は不要（CPU だけで動く）

## セットアップ

PowerShell で、プロジェクトのルートから実行する。

```powershell
# 1. 環境変数ファイルを作る（必要に応じて .env を編集する）
Copy-Item .env.example .env

# 2. コンテナをビルドして起動する（初回は ComfyUI のビルドに時間がかかる）
docker compose up -d --build

# 3. モデルをダウンロードする（約12GB。image-embedder はモデルがないと起動に失敗し、ダウンロードのあとに起動し直す。
#    voice はモデルがなくても起動し、最初の生成のときに読み込む）
powershell -ExecutionPolicy Bypass -File scripts\setup-models.ps1
```

## 使っているモデルとライセンス

モデルはこのリポジトリに含めない。セットアップの `scripts/setup-models.ps1` で取得する。

### 効果音：Stable Audio Open 1.0

効果音は Stable Audio Open 1.0 で作っています。Powered by Stability AI

This Stability AI Model is licensed under the [Stability AI Community License](https://huggingface.co/Comfy-Org/stable-audio-open-1.0/blob/main/LICENSE.md), Copyright © Stability AI Ltd. All Rights Reserved.

- 研究・非商用の利用は無料
- 商用の利用（社内の業務で使うことを含む）では、Stability AI への登録が要る。年間の売上が 100 万ドルを超える組織は、企業向けのライセンスが要る
- ライセンスの本文は、モデルを取得する所（`Comfy-Org/stable-audio-open-1.0`）にある。元の `stabilityai/stable-audio-open-1.0` は、利用の同意をしないと見られない
- 説明の文章の読み取りには T5-base（`google-t5/t5-base`。Apache-2.0）を使う

### ボイス：Style-Bert-VITS2

- [Style-Bert-VITS2](https://github.com/litagin02/Style-Bert-VITS2)（[AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html)）を `voice` のコンテナで使う。`voice` のソースはこのリポジトリの `voice/` にある
- BERT（[ku-nlp/deberta-v2-large-japanese-char-wwm](https://huggingface.co/ku-nlp/deberta-v2-large-japanese-char-wwm)）と、声のモデル jvnv-F1-jp・jvnv-M1-jp（[litagin/style_bert_vits2_jvnv](https://huggingface.co/litagin/style_bert_vits2_jvnv)。JVNV コーパスで学習したもの）は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- モデルはこのリポジトリに含めない。`scripts/setup-models.ps1` で `data/voice` に取得する
- ほかの声のモデルを置くときは、そのモデルのライセンスに従う。作った声を使うときも、声のモデルのライセンスに従う

## 動作確認

| サービス | 確認方法 |
|---|---|
| backend | ブラウザで http://localhost:8000/api/health を開く（API ドキュメントは http://localhost:8000/api/docs） |
| frontend | ブラウザで http://localhost:5173 を開き、`.env` の `INITIAL_ADMIN_LOGIN_ID` と `INITIAL_ADMIN_PASSWORD` でログインする（最初の管理者は、ユーザーが0人のときに backend の起動時に作られる） |
| ComfyUI | ブラウザで http://localhost:8188 を開く |
| image-embedder | ブラウザで http://localhost:8100/health を開く（起動のあと、モデルの読み込みに 30 秒ほどかかる） |
| forma-runner | ブラウザで http://localhost:8180/health を開く（3D モデルの台本を計算する。Forma の版が表示される） |
| voice | ブラウザで http://localhost:8190/health を開く（声を作る。Style-Bert-VITS2 の版が表示される）。置いた声の一覧は http://localhost:8190/voices |
| Ollama | `docker compose exec ollama ollama run qwen2.5:0.5b "こんにちは"` |
| DB | `docker compose exec db psql -U studio -d studio -c "SELECT extversion FROM pg_extension WHERE extname='vector';"` |

ComfyUI で LoRA を使った画像生成を試すには、画面の「Load」から [docker/comfyui/workflows/test_lcm_lora.json](docker/comfyui/workflows/test_lcm_lora.json) を読み込むか、API に送信する。

```powershell
$body = @{ prompt = (Get-Content docker\comfyui\workflows\test_lcm_lora.json -Raw | ConvertFrom-Json) } | ConvertTo-Json -Depth 10
Invoke-RestMethod -Method Post -Uri http://localhost:8188/prompt -ContentType 'application/json' -Body $body
```

生成した画像は `data/comfyui/output/` に保存される。

## テスト・静的チェック

```powershell
# backend（テストは開発用とは別の DB（studio_test）を使う。なければ自動で作られる）
docker compose exec backend pytest
docker compose exec backend ruff check .
docker compose exec backend ruff format --check .

# DB のマイグレーションを適用する（backend の起動時にも自動で適用される）
docker compose exec backend alembic upgrade head

# image-embedder（モデルを読み込まずに動く。モデルがなくてコンテナが動いていないときは
# docker compose run --rm --no-deps image-embedder pytest のように run で実行する）
docker compose exec image-embedder pytest
docker compose exec image-embedder ruff check .
docker compose exec image-embedder ruff format --check .

# forma-runner（本物の Forma のコマンドを動かす）
docker compose exec forma-runner pytest
docker compose exec forma-runner ruff check .
docker compose exec forma-runner ruff format --check .

# voice（モデルは読み込まず、生成の部分を偽物にする）
docker compose exec voice pytest
docker compose exec voice ruff check .
docker compose exec voice ruff format --check .

# frontend
docker compose exec frontend npm test
docker compose exec frontend npm run lint
docker compose exec frontend npm run format:check
docker compose exec frontend npm run typecheck
```

## よく使うコマンド

```powershell
docker compose ps          # 状態を確認する
docker compose logs -f     # ログを表示する
docker compose down        # 停止する（データは残る）
docker compose down -v     # 停止して DB と Ollama のデータも削除する

# image-embedder のコードを変えたとき：起動し直す（自動の再読み込みはしない）
docker compose restart image-embedder

# forma-runner のコードを変えたとき：起動し直す（自動の再読み込みはしない）
docker compose restart forma-runner

# voice のコードや声のファイルを変えたとき：起動し直す（自動の再読み込みはしない。読み込んだ声はメモリに残るため）
docker compose restart voice

# frontend の依存関係（package.json）を変えたとき：node_modules を作り直して起動する
docker compose up -d --build -V frontend
```

## バックアップと復元

PowerShell で、プロジェクトのルートから実行する（コンテナが動いている必要がある）。詳細は [docs/specs/07_backup.md](docs/specs/07_backup.md)。

```powershell
# DB と .env を backups\<日時>\ に保存する（7 世代を残す）。モデルも写すときは -IncludeModels を付ける
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1

# 別の DB に戻して中身を確かめる（開発用のデータは変えない）
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\<日時> -Database studio_restore_check

# 開発用の DB を戻す（backend を止めて戻し、起動し直す。確認で yes を入力する）
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\<日時>
```

- `.env` はスクリプトでは戻さない。必要なときは、バックアップのフォルダの `.env` を手で写す
- `backups/` には `.env` とパスワードのハッシュが入る（Git に含めない）

## API の型の作り直し（frontend）

frontend の API の型（`frontend/src/api/generated/types.gen.ts`）は、backend の OpenAPI から自動で作る。backend の API（リクエスト・レスポンスの型）を変えたら、次のコマンドで作り直し、backend の変更と一緒にコミットする。

```powershell
# backend のコンテナが動いている必要がある（http://backend:8000/api/openapi.json を読む）
docker compose exec frontend npm run generate:api
```

- 作られたファイルは手で直さない。設定は `frontend/openapi-ts.config.ts`
- 画面のコードからは、`frontend/src/services/<機能>/types.ts` で書き出した型を使う（詳細は `docs/specs/06_frontend_architecture.md` の「8.」）

## ディレクトリ構成

```
├── docker-compose.yml
├── .env.example           # 環境変数のひな形
├── docs/                  # 仕様書（specs/）・運用手順書（operations.md）・README の画像（images/）
├── backend/               # バックエンド（FastAPI）
├── frontend/              # フロントエンド（React）
├── image-embedder/        # 画像検索の特徴を作る API（FastAPI + CLIP・DINOv2）
├── forma-runner/          # 3D モデルの台本を計算する API（FastAPI + Forma の CLI）
├── voice/                 # 日本語の文章から声を作る API（FastAPI + Style-Bert-VITS2）
├── docker/
│   ├── comfyui/           # ComfyUI の Dockerfile とテスト用ワークフロー
│   └── db/init/           # DB の初期化 SQL
├── scripts/               # セットアップ・バックアップ・復元のスクリプト
├── data/                  # モデル・生成画像（Git に含めない）
└── backups/               # バックアップ（Git に含めない）
```
