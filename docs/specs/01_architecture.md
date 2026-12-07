# 01. システム構成

> ステータス：たたき台（2026-11-12 作成、同日更新。2026-11-25 にフェーズ7の image-embedder を追加。2026-12-03 にフェーズ9の forma-runner を追加）

## 1. 前提

- 位置づけは**モック（機能確認用）**。利用者は2〜3人を想定する
- 回答や画像の品質・速度は求めない。**機能が動くことを確認できればよい**
- 開発用の Windows PC 上で、Docker Desktop と Docker Compose を使って動かす
- **GPU は使わず、CPU だけで動かす**（標準構成）

### 動作環境

| 項目 | 内容 |
|---|---|
| OS | Windows 11 + Docker Desktop（WSL2 バックエンド） |
| メモリ | 32GB（そのうち Docker に約16GB を割り当て） |
| GPU | 使わない。参考：RTX 2070 SUPER（VRAM 8GB）があり、コンテナから使えることは確認済み |

## 2. コンテナ構成

```
[ブラウザ]
    │
    ├── frontend（React）  :5173
    │       │
    └── backend（FastAPI） :8000
            ├── db（PostgreSQL + pgvector） :5432
            ├── ollama（LLM・埋め込み）      :11434
            ├── comfyui（画像生成・効果音）  :8188
            ├── image-embedder（画像の特徴） :8100（フェーズ7）
            ├── forma-runner（3D モデル）    :8180（フェーズ9）
            └── voice（ボイス）              :8190（フェーズ11）
```

| サービス | イメージ | 役割 |
|---|---|---|
| frontend | 独自ビルド（Node.js） | React + TypeScript + Vite の画面 |
| backend | 独自ビルド（Python） | FastAPI。認証、権限チェック、Ollama・ComfyUI・DB の呼び出し |
| db | `pgvector/pgvector` | ユーザー・プロジェクト・履歴・RAG 用ベクトル |
| ollama | `ollama/ollama` | LLM と埋め込みモデルの実行（CPU） |
| comfyui | 独自ビルド（CPU 版 PyTorch + ComfyUI） | 画像生成と、効果音（フェーズ10。`27_api_sound.md`）の生成（`--cpu` オプションで起動）。公式の Docker イメージがないため、Dockerfile を用意する |
| image-embedder | 独自ビルド（CPU 版 PyTorch + transformers + FastAPI） | 画像検索の特徴（CLIP・DINOv2）とサムネイルを作る小さな API（フェーズ7。`25_api_image_search.md` の「2.」）。コンテナの中のポートは 8000、開発中はホストの 8100 に公開する（backend の 8000 と重ならないように） |
| forma-runner | 独自ビルド（Forma の CLI + Python + FastAPI） | 3D モデルの台本を Forma で計算し、GLB・プレビューの画像を作る小さな API（フェーズ9。`26_api_model3d.md` の「2.」）。台本 1 本ごとに Forma のコマンドを別のプロセスで動かし、時間・メモリに上限を付ける。コンテナの中のポートは 8000、開発中はホストの 8180 に公開する |
| voice | 独自ビルド（CPU 版 PyTorch + Style-Bert-VITS2 + FastAPI） | 日本語の文章から声を作る小さな API（フェーズ11。`28_api_voice.md` の「2.」）。声のモデルは `data/voice` に置く。コンテナの中のポートは 8000、開発中はホストの 8190 に公開する |

- 利用者がアクセスするのは frontend と backend だけ。ollama・comfyui・image-embedder・forma-runner・voice・db は backend からのみ呼び出す
- 開発中は、動作確認のために ollama・comfyui・db のポートもホストに公開する
- イメージのバージョンは固定する（`latest` タグは使わない）

## 3. 使用するモデル（最軽量）

品質ではなく、機能の確認を目的に、できるだけ小さいモデルを使う。

| 用途 | モデル | 配置先 | サイズ |
|---|---|---|---|
| LLM（チャット） | `qwen2.5:0.5b` | Ollama | 397MB |
| LLM（切り替え確認用） | `gemma3:270m` | Ollama | 291MB |
| 埋め込み（RAG） | `granite-embedding:278m`（多言語対応、768次元） | Ollama | 562MB |
| 画像生成 | `v1-5-pruned-emaonly-fp16.safetensors`（SD1.5） | ComfyUI checkpoints | 2.1GB |
| LoRA | `lcm-lora-sdv1-5.safetensors`（LCM-LoRA） | ComfyUI loras | 135MB |

- 「プロジェクトごとに使えるモデルを切り替える」機能を確認するため、LLM は2種類を用意する
- LCM-LoRA を使うと、CPU でも4ステップ程度で画像を生成でき、LoRA を適用する機能の確認も兼ねられる
- 画像のサイズは 512×512 に抑える
- モデルは `scripts/setup-models.ps1` でダウンロードする

フェーズ7（画像検索）で追加するモデル（`25_api_image_search.md` の「1.」）：

| 用途 | モデル | 配置先 | サイズ |
|---|---|---|---|
| 画像検索：同じキャラ | `openai/clip-vit-base-patch32`（画像の特徴 512 次元） | image-embedder（Hugging Face のキャッシュ） | 約 600MB |
| 画像検索：類似画像 | `facebook/dinov2-base`（CLS の特徴 768 次元） | 同上 | 約 350MB |

- `scripts/setup-models.ps1` で、image-embedder のコンテナを使って Hugging Face から取得し、`data/image-embedder/hf/` に置く。image-embedder は実行中にダウンロードしない（`HF_HUB_OFFLINE=1`。Hugging Face からのダウンロードが遅く（2026-11-24 の試しで毎秒 200KB ほど）、起動が読めなくなるため）
- モデルの版（リビジョン）は、取得したときのコミットの ID で固定する（`08_backend_additions.md` の「5.」）

フェーズ10（効果音）で追加するモデル（`27_api_sound.md` の「1.」）：

| 用途 | モデル | 配置先 | サイズ |
|---|---|---|---|
| 効果音 | `stable-audio-open-1.0.safetensors`（Stable Audio Open 1.0。Stability AI Community License） | ComfyUI checkpoints | 4.85GB |
| 効果音の文章の読み取り | `t5-base.safetensors`（`google-t5/t5-base` の `model.safetensors` の名前を変えたもの。Apache-2.0） | ComfyUI text_encoders | 0.9GB |

- `scripts/setup-models.ps1` でダウンロードする。効果音のモデルは、利用の同意が要らない `Comfy-Org/stable-audio-open-1.0`（ComfyUI 向けの写し。ライセンスは元と同じ）から取る。Hugging Face からのダウンロードは遅いことがある（2026-12-05 の試しで毎秒 170KB ほど。4.85GB に数時間）ため、ブラウザなどで取得して置いてもよい

フェーズ11（ボイス）で追加するモデル（`28_api_voice.md` の「1.」）：

| 用途 | モデル | 配置先 | サイズ |
|---|---|---|---|
| ボイスの文章の読み取り | `ku-nlp/deberta-v2-large-japanese-char-wwm`（BERT。CC BY-SA 4.0） | `data/voice/bert` | 1.32GB |
| 声（女性） | `litagin/style_bert_vits2_jvnv` の `jvnv-F1-jp`（JP-Extra 版。CC BY-SA 4.0） | `data/voice/voices/jvnv-F1-jp` | 251MB |
| 声（男性） | 同じリポジトリの `jvnv-M1-jp`（同上） | `data/voice/voices/jvnv-M1-jp` | 約 250MB |

- `scripts/setup-models.ps1` でダウンロードする。版は取得したときのコミットの ID で固定する（BERT `547b0e8b044fba3f9b84d0ab9f990440bd130c8b`、jvnv `205830ca1d49e666ddfbf2a755f0108e9cade4dd`。2026-12-05 に確かめた）。すでにファイルがあれば取らない
- ほかの声は、`data/voice/voices/<名前>/` に置けば使える（`28_api_voice.md` の「2.」の「声の置き方」）

### 使用するイメージ・バージョン

| サービス | バージョン |
|---|---|
| db | `pgvector/pgvector:0.8.7-pg17`（PostgreSQL 17 + pgvector 0.8.7） |
| ollama | `ollama/ollama:0.40.16` |
| comfyui | ComfyUI v0.45.2 + PyTorch 2.15.0（CPU 版）、ベースは `python:3.12-slim-bookworm` |
| image-embedder | PyTorch 2.15.0（CPU 版）+ transformers 5.22.2、ベースは `python:3.12-slim-bookworm`（フェーズ7。ComfyUI と同じ版で、試しで動いた組み合わせ。詳細は `08_backend_additions.md` の「5.」） |
| forma-runner | Forma `v0.4.2`（コミット `2d6fa78`。ソースからビルド。ビルドは `rust:1.83-alpine`）+ image-embedder と同じ Python・FastAPI、ベースは `python:3.12-slim-bookworm`（フェーズ9。詳細は `08_backend_additions.md` の「6.」） |
| voice | Style-Bert-VITS2 2.5.0 + PyTorch 2.15.0（CPU 版）、ベースは `python:3.11-slim-bookworm`（フェーズ11。試しで動いた組み合わせ。詳細は `08_backend_additions.md` の「8.」） |

## 4. ディレクトリ構成（案）

```
local-ai-studio/
├── docker-compose.yml
├── .env.example          # 環境変数のひな形（.env は Git に含めない）
├── docs/
├── docker/
│   └── comfyui/
│       └── Dockerfile
├── backend/              # FastAPI
├── frontend/             # React
├── scripts/
│   ├── setup-models.ps1  # モデルのダウンロード
│   ├── backup.ps1        # バックアップ（07_backup.md）
│   └── restore.ps1       # 復元（同上）
├── backups/              # バックアップの保存先。Git に含めない（07_backup.md）
└── data/                 # Git に含めない
    ├── comfyui/
    │   ├── models/
    │   │   ├── checkpoints/  # 画像生成モデル（ホストから直接ファイルを置ける）
    │   │   ├── loras/        # LoRA（同上）
│   │   └── text_encoders/ # 効果音の文章の読み取り（T5。フェーズ10）
    │   ├── input/
    │   └── output/           # 生成した画像
    ├── image-embedder/
    │   └── hf/               # 画像検索のモデル（Hugging Face のキャッシュ。フェーズ7）
    └── voice/                # ボイスのモデル（フェーズ11）
        ├── bert/             # BERT
        └── voices/           # 声（フォルダ 1 つが 1 つの声）
```

- フェーズ7で、`image-embedder/`（画像の特徴を作る API のコード・Dockerfile・テスト）をプロジェクトの直下に足す（`08_backend_additions.md` の「5.」）
- フェーズ9で、`forma-runner/`（3D モデルを作る API のコード・Dockerfile・テスト）をプロジェクトの直下に足す（`08_backend_additions.md` の「6.」）。Forma のソースはこのリポジトリに入れない（イメージを作るときに GitHub から取る）。`data/` には何も足さない
- フェーズ10で、`data/comfyui/models/text_encoders/` を足す（効果音の T5）。効果音のモデル本体は `checkpoints/` に置く。新しいコンテナは足さない
- フェーズ11で、`voice/`（ボイスを作る API のコード・Dockerfile・テスト）をプロジェクトの直下に、`data/voice/`（BERT と声）を足す（`08_backend_additions.md` の「8.」）
- フェーズ24で、`data/llm-import/`（取り込む LLM の GGUF を管理者が置くフォルダ。backend が読むだけ）を足す（`08_backend_additions.md` の「15.」）

- DB と Ollama のデータは、Docker の名前付きボリューム（`db-data`、`ollama-data`）に保存する
  - Windows のフォルダをマウントすると、ファイルの読み込みが遅く、PostgreSQL では権限の問題も起きやすいため
  - Ollama のモデルは `ollama pull` で管理するので、ホストから直接触る必要がない
- ComfyUI のモデルと生成画像は `data/` 配下に置き、Git には含めない

## 5. 処理の実行方針

- CPU で動かすため、LLM と画像生成は時間がかかる（画像1枚に数十秒〜数分程度）
- 重い処理（LLM・画像生成）は、backend で1件ずつ順番に実行する
- 画像検索の特徴は 1 枚 0.3 秒ほど（CPU、2つのモデルの合計。2026-11-24 の試し）。image-embedder の中で1件ずつ順に処理する。2つのモデルを読み込むと、メモリを 2GB ほど使う（試しのコンテナで約 2GB。comfyui の約 8GB と合わせても、Docker に割り当てた約 16GB に収まる）。`feature/7-image-embedder` での実測（2026-11-25）：1 枚 0.36 秒（最大 0.46 秒）、`docker stats` のメモリは約 400MB（試しの約 2GB より少ない。数え方の違いとみられるが、詳しくは調べていない。余裕を見て 2GB として考える）。レビューでの測定では、待機中の常駐メモリ（VmRSS）が約 1.1GB、8000×5000 の画像を 1 枚処理したときの最大が約 2.2GB だった、起動から使えるまで約 30 秒
- 3D モデルの計算は、ほとんど 1〜20ms（2026-12-03 の試し。`26_api_model3d.md` の「1.」）。forma-runner の中で 1 本ずつ順に処理し、1 本は 10 秒・メモリ 1GB までで止める。待機中のメモリは 1MB 未満（Forma の HTTP サーバーでの測定。forma-runner は Python の分が足される）
- 画面では、処理中であることが分かる表示を出す（チャットは逐次表示、画像生成は進捗表示）

### メモリ不足のおそれ（2026-12-05）

**開発環境（Docker に約 16GB）では、複数の機能を同時に使うと、メモリが足りなくなることがある。** 機能ごとのメモリは次のとおり（実測。モデルを読み込むと、使い終わってもメモリに残る）。

| 機能（コンテナ） | メモリ |
|---|---|
| 画像生成（comfyui） | 約 8GB |
| 効果音（comfyui。フェーズ10） | 常駐 約 6GB、最大 約 9GB |
| 画像生成と効果音を交互に使う（comfyui） | 最大 約 13GB（両方のモデルが残る） |
| ボイス（voice。フェーズ11） | 常駐 3〜4GB、最大 約 4.6GB（使うまでは読み込まない。声を複数使うと、声ごとに増える） |
| 画像検索（image-embedder） | 常駐 約 1GB、最大 約 2GB |
| チャット・RAG（ollama） | 使う LLM による（最軽量のモデルで 1GB 前後） |

- 機能ごとには 16GB に収まるが、合計すると超える組み合わせがある（例：画像生成と効果音を交互に使ったあとにボイスを使う）
- 足りなくなると、コンテナが止められる（OOM）か、処理が失敗する。そのときは `docker compose restart <サービス名>` でメモリを空ける（`docs/operations.md` の障害時の対応）
- モックで、利用者は 2〜3 人のため、同時に使わない運用で受け入れる。対策（モデルの解放、Docker に割り当てるメモリを増やす、など）は、必要になったら決める
- 試しの結果：効果音は `data/se-trial/RESULT.md`、ボイスは `data/voice-trial/RESULT.md`（Git に含めない）

## 6. 将来 GPU を使う場合

- `docker-compose.gpu.yml` などの追加ファイルで、ollama と comfyui に GPU の設定を足せる構成にしておく
- GPU を使う場合は、LLM と画像生成で VRAM（8GB）を分け合う必要があるため、メモリの解放や切り替えの方針を別途定める

## 7. フェーズ1（基盤構築）の範囲

1. `docker-compose.yml` に db・ollama・comfyui を定義する
2. それぞれのコンテナを起動し、単体で動作を確認する
   - ollama：軽量な LLM をダウンロードし、チャットの応答が返る
   - comfyui：ブラウザで画面を開き、LoRA を適用して画像を1枚生成できる
   - db：接続でき、pgvector の拡張機能を有効にできる
3. 応答や生成にかかる時間を記録する

frontend と backend はフェーズ2で追加する。

### フェーズ1 の確認結果（2026-11-12）

| 確認項目 | 結果 | 時間・リソース |
|---|---|---|
| db：pgvector の有効化 | ✅ pgvector 0.8.7 が有効。ベクトルの距離計算ができる | メモリ 約30MB |
| ollama：チャット（qwen2.5:0.5b） | ✅ 日本語の質問に日本語で回答 | 約0.3秒（48 tok/s） |
| ollama：チャット（gemma3:270m） | ✅ 日本語の質問に回答 | 約0.2秒（32 tok/s） |
| ollama：埋め込み（granite-embedding:278m） | ✅ 768次元のベクトルを取得 | 2件で約1.6秒 |
| comfyui：SD1.5 + LCM-LoRA で 512×512 を生成 | ✅ API 経由で生成し、画像を保存 | 初回 約76秒（モデル読み込みを含む）、2回目 約34秒 |

- ollama のメモリ使用量は 約0.7GB
- comfyui はモデルを読み込むと、メモリを **約8GB** 使う（CPU では fp16 のモデルを fp32 に展開するため）。Docker に割り当てたメモリ（約16GB）の半分を占めるので、フェーズ2 以降でコンテナを増やす際は注意する
- ComfyUI の初回ビルドには、回線の速度によって30分以上かかる
