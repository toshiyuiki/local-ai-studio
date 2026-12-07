# 28. API：ボイス（Style-Bert-VITS2）

> ステータス：たたき台（2026-12-05 作成）

フェーズ11で作る API と、新しいコンテナ `voice` の仕様。テーブルの定義は `38_data_voice.md`、画面は `1A_screen_voice.md` を参照。backend の API は効果音（`27_api_sound.md`）と同じ作りにし、違う点を中心に書く。

## 1. 決定事項（`feature/11-spec`、2026-12-05）

| 項目 | 決定 | 理由 |
|---|---|---|
| 作り方 | 新しいコンテナ `voice` を作り、Style-Bert-VITS2 のライブラリ版を FastAPI で包む（forma-runner・image-embedder と同じ形。「2.」） | ライブラリが AGPL-3.0 で、backend から切り離しておける。版の固定（`numpy<2`・`transformers<5`）が backend・image-embedder に影響しない |
| 処理 | 効果音と同じジョブの方式。backend の作業者（`voice_worker`）が待ちの一覧から 1 件ずつ取り出して `voice` に送る。作成の API はすぐ返し、画面は 2 秒ごとに状態を取り直す。1 人 3 件まで | 短い文でも約 9 秒、長い文は音の長さとほぼ同じ時間、最初の 1 本は読み込みで約 1 分かかるため |
| 声の選び方 | `voice` のフォルダに置いた声（複数可）を一覧にし、画面で声とスタイル（Neutral・Happy など）を選ぶ。管理者の画面での声の一覧・プロジェクトごとの許可は作らない。プロジェクトでは機能の有効・無効だけを切り替える（効果音と同じ） | 声を足すときはフォルダに置くだけにする。許可の仕組みは、作る量に比べて得るものが少ない |
| モデルの入手 | BERT（`ku-nlp/deberta-v2-large-japanese-char-wwm`）と声 `jvnv-F1-jp`・`jvnv-M1-jp`（`litagin/style_bert_vits2_jvnv`）を `scripts/setup-models.ps1` で取る。ほかの声は手で置ける（「2.」の「声の置き方」）。リポジトリには含めない（`00_overview.md` の Q7） | Q7 の決定のとおり。女性・男性の 2 つを入れて、声の選択を確かめられるようにする |
| 入力 | 文章（1〜300 文字）、声、スタイル、速さ（0.5〜2.0）、スタイルの強さ（0.0〜10.0）、声の高さ（0.7〜1.3）。どれも小数第 1 位まで。そのほかの値（抑揚・ノイズなど）はライブラリの既定のまま | 300 文字は、読み上げで約 1 分、生成も約 1 分で終わる長さ。ほかの人を長く待たせない |
| 言語 | 日本語だけ（`Languages.JP`）。英字は日本語の読みで読まれる（試しで、API・URL・HTTPS・Docker が読めた） | 使う BERT と声が日本語向け |
| 共有 | しない。生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も同じ） | 生成画像・効果音と同じ（`00_overview.md` の Q4） |
| 音の保存 | `voice` が FLAC（44.1kHz、16 ビット、モノラル）にして返し、backend が DB（`bytea`）に保存する | 効果音と同じ形式。約 50KB/秒（試しの音で測った） |
| ライセンス | Style-Bert-VITS2 は AGPL-3.0、BERT・jvnv は CC BY-SA 4.0。ボイスの画面と README に説明を入れる（`1A_screen_voice.md` の「3.」） | Q7 と同じく、モックで個人の作品として扱うため。`voice` のソースは公開リポジトリにある |
| メモリ | 対策はしない。足りなくなったら `docker compose restart voice`（`01_architecture.md` の「メモリ不足のおそれ」） | 効果音と同じく、利用者 2〜3 人のモックで、同時に使わない運用で受け入れる |

### 試しの結果（2026-12-05。参考）

詳細は `data/voice-trial/RESULT.md`（Git に含めない）。

- `style-bert-vits2==2.5.0`、Python 3.11、PyTorch 2.15.0（CPU 版）、CPU 8 スレッドで動いた
- そのままでは動かず、版の固定が要る：`numpy<2`（読みの辞書のライブラリが numpy 1 系向け）、`transformers<5`（5 系は BERT を float16 で読み込み、声のモデルと型が合わない）
- 読みの辞書（open_jtalk の辞書、22.6MB）は、初めて使うときに GitHub から取られる。イメージを作るときに入れておく
- 時間（読み込んだあと）：短い文（6 文字）で約 9 秒、45 文字で 9〜16 秒、152 文字で 29 秒（音は 27 秒）。最初の 1 本は約 46 秒（辞書の取得を含むと約 78 秒）
- 読み込み：import 7 秒、BERT 7〜28 秒、声のモデル 12 秒
- 速さ（`length`）・スタイルの強さ（`style_weight`）・声の高さ（`pitch_scale`）は、どれも変えて動いた（`feature/11-spec` で確かめた）。速さ 0.5（`length` 2.0）で音と時間が約 2 倍、声の高さを 1.0 以外にすると約 3〜4 秒長くなる（pyworld で後から変えるため）。スタイルの強さは時間に影響しない
- メモリ：読み込んだあと約 1GB、生成中は 2.4GB、長い文で最大 4.6GB、そのあと 3〜4GB が常駐

## 2. `voice`（新しいコンテナ）

このプロジェクトで作る小さな API（FastAPI）。コンテナは `01_architecture.md`、ライブラリと設定値は `08_backend_additions.md` の「8.」を参照。backend だけが呼ぶ（利用者のブラウザからは呼ばない）。

| 項目 | 内容 |
|---|---|
| 接続先（backend の設定） | 環境変数 `VOICE_BASE_URL`（既定 `http://voice:8000`） |
| タイムアウト（backend） | 接続は 5 秒。読み込みは、声の一覧が 10 秒、声の生成が 600 秒（300 文字・速さ 0.5 で音が約 2 分、最初の 1 本は読み込みが加わるため） |

### 声の置き方

```
data/voice/
├── bert/                    # ku-nlp/deberta-v2-large-japanese-char-wwm
│   ├── config.json
│   ├── model.safetensors
│   ├── special_tokens_map.json
│   ├── tokenizer_config.json
│   └── vocab.txt
└── voices/
    ├── jvnv-F1-jp/          # フォルダの名前が声の名前になる
    │   ├── config.json
    │   ├── jvnv-F1-jp_e160_s14000.safetensors
    │   └── style_vectors.npy
    └── jvnv-M1-jp/
```

- `data/voice` を `voice` のコンテナの `/models` に読み取り専用でマウントする
- 声は `voices/` の下のフォルダ 1 つが 1 つの声。フォルダに `config.json`・`style_vectors.npy`・`*.safetensors`（1 つだけ）がそろっているものを声として扱う。そろっていないフォルダ、名前が `^[A-Za-z0-9._-]{1,100}$` に合わないフォルダ（`.` で始まるものも）は無視する
- スタイルは `config.json` の `data.style2id` の並び。話者は `data.spk2id` の最初の 1 人だけを使う（話者が複数いる声で、ほかの話者を選ぶことはしない）
- 声は、フォルダに置けば、`voice` を起動し直さなくても一覧に出る（一覧は呼ばれるたびにフォルダを読む）。声のファイルを置き換えたときは `docker compose restart voice`（読み込んだ声はメモリに残るため）

### API

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/health` | `{"status": "ok", "style_bert_vits2_version": "2.5.0"}` |
| GET | `/voices` | 声の一覧（下記） |
| POST | `/synthesize` | 声を作る（下記） |

#### `GET /voices`

応答（200）：

```json
[
  {"name": "jvnv-F1-jp", "styles": ["Neutral", "Angry", "Disgust", "Fear", "Happy", "Sad", "Surprise"]},
  {"name": "jvnv-M1-jp", "styles": ["Neutral", "Angry", "Disgust", "Fear", "Happy", "Sad", "Surprise"]}
]
```

- 声の名前の順。声がなければ空の配列
- BERT がない（`bert/` に `config.json` がない）ときも一覧は返す（生成のときに `bert_not_found`）

#### `POST /synthesize`

リクエスト：

```json
{"text": "本日の会議は午後三時からです。", "voice": "jvnv-F1-jp", "style": "Happy", "speed": 1.0, "style_weight": 1.0, "pitch": 1.0}
```

応答（200）：

```json
{"audio": "<base64>", "sample_rate": 44100, "duration_sec": 4.24, "elapsed_ms": 6300, "style_bert_vits2_version": "2.5.0"}
```

処理の順：

1. BERT を読み込んでいなければ読み込む。`bert/` がなければ 400（`bert_not_found`）
2. 声が一覧にない（フォルダがない・ファイルがそろっていない）なら 400（`voice_not_found`）。スタイルがその声にないなら 400（`style_not_found`）
3. 声を読み込んでいなければ読み込む。読み込んだ声はメモリに残す（手放さない。メモリの対策はしない）
4. `TTSModel.infer` を呼ぶ。`language=JP`、`speaker_id` は `spk2id` の最初の話者、`style`、`style_weight`、`length=1/speed`、`pitch_scale=pitch`。そのほか（`sdp_ratio`・`noise`・`noise_w`・`intonation_scale`・`line_split`（改行で分け、間に 0.5 秒の無音）など）はライブラリの既定のまま
5. 出力（16 ビットの整数の配列）を、soundfile で FLAC（`PCM_16`）にする
6. 想定しない例外は 400（`synthesis_failed`。ログに出す）

- 1 本ずつ順に作る（スレッドが 1 本の `ThreadPoolExecutor` を lifespan で作る。image-embedder・forma-runner と同じ）。BERT・声の読み込みも同じスレッドで行う
- 起動したときには読み込まない（BERT・声は最初の生成のときに読み込む）。ボイスを使わない間は、メモリを約 1GB 以上使わずに済むため
- エラーの応答（400）：`{"detail": {"code": "voice_not_found", "message": "..."}}`。`code` は `bert_not_found`・`voice_not_found`・`style_not_found`・`synthesis_failed`。`message` は 1,000 文字まで
- 形の確かめ（違えば 422。FastAPI の標準）：`text` は 1〜300 文字で、空白だけ・NUL 文字は不可。`voice` は 1〜100 文字、`style` は 1〜50 文字。`speed`・`style_weight`・`pitch` の範囲は backend と同じ（「5.」の作成）。backend で確かめたものを受け取る前提だが、`voice` を単独で呼んでも壊れないように確かめる
- 途中で止める API は作らない（ライブラリに止める手段がない）。取り消された生成も、`voice` では最後まで作られ、backend が結果を捨てる（「3.」）

#### イメージの作り方

- ベースは `python:3.11-slim-bookworm`（試しと同じ。Style-Bert-VITS2 2.5.0 が動いた版）。パッケージは uv の `pyproject.toml` と `uv.lock` で固定する。PyTorch は CPU 版の配布元から入れる
- 読みの辞書（pyopenjtalk の辞書）は、イメージを作るときに取得しておく（短い文の読みを 1 回作る。実行中には取りに行かない）
- 読みの辞書のライブラリなどのビルドに要るもの（`build-essential`・`cmake`）は、ビルドの段だけに入れ、動かすイメージには入れない
  - 実装で決めた点（`feature/11-voice-runner`）：使う依存はどれも x86_64 の wheel があり、ビルドの道具は要らなかった（1 段の Dockerfile）
- root ではないユーザーで動かす。`voice` のコンテナには、秘密の値（DB のパスワードなど）を渡さない
  - 実装で決めた点：ユーザー名は `sbv2`（`voice` は Debian に最初からあるグループの名前で、同じ名前のユーザーを作れなかった）
- イメージの大きさは約 3.3GB（`feature/11-voice-runner` で作ったもの）
- Uvicorn は `--reload` を使わない（コードを変えたら `docker compose restart voice`）

#### 確かめた結果（`feature/11-voice-runner`、2026-12-05）

本物のモデル（BERT・jvnv-F1-jp）で、`voice` を単独で動かして確かめた。

- 起動したあとのメモリは約 57MB（モデルを読み込まない）。1 本作ったあとは約 1.7GB
- 最初の 1 本（45 文字、Happy）は 51 秒（BERT・声の読み込みを含む。辞書は取りに行かなかった）、2 本目は 7.7 秒
- 速さ 0.8・声の高さ 1.2・スタイルの強さ 3.0（Sad）で 10.3 秒
- 声・スタイルがないときの 400、範囲の外の 422 が仕様どおりに返った

## 3. 生成の作業者

効果音の作業者（`27_api_sound.md` の「4.」）と同じ流れの、別の作業者を 1 つ足す（`voice_worker`）。ComfyUI ではなく `voice` を呼び、1 回の呼び出しで結果が返る点が違う。

1. 起動したときに、`running` の生成を `error`（「生成が中断されました」）にする
2. `queued` の生成を ID の古い順に 1 件取り出し、`running` にして `started_at` を入れる（行をロックして取り出す）
3. `voice` の `POST /synthesize` に、生成の値を送って待つ
4. 生成の行をロックし、まだ `running` のままなら、音・大きさ・音の長さを保存し、`completed` にして `finished_at` を入れる。取り消されていたら保存しない
5. 失敗したら `error` にし、`error_message` に理由を入れて、`finished_at` を入れる（取り消されていたら何もしない）
6. 次の生成へ進む。なければ 2 秒待ってから確かめ直す

| 失敗の理由 | `error_message` |
|---|---|
| `voice` に接続できない | ボイスのサービスに接続できません |
| 600 秒たっても応答がない | 時間内に生成が終わりませんでした |
| `bert_not_found` | ボイスの BERT のモデルがありません |
| `voice_not_found` | 声「○○」が見つかりません |
| `style_not_found` | 声「○○」にスタイル「○○」がありません |
| そのほか（`synthesis_failed`、想定しない応答・例外） | 声を生成できませんでした（想定しない例外はログに出す） |

- 取り消し：`running` の生成を取り消しても、`voice` の処理は止まらない。作業者は応答を待ち、4. で取り消されていることを見て結果を捨てる。そのため、取り消した直後でも、次の生成はその処理が終わるまで始まらない
- 画像生成・効果音の作業者とは別に動く。`voice` は 1 本ずつ作るが、呼ぶのはこの作業者だけなので、`voice` の中で待つことはない
- 効果音の作業者と同じ処理（取り出し、失敗・中断の保存、ループ）は、`app/services/generation_jobs.py`（ComfyUI に依存しない共通の処理。`refactor/11` で `comfyui_jobs.py` から分けた）のものを使う。ComfyUI に依存する部分（送って待つ・取り消し・後片付け）は使わない。無理に共通にしない（画像生成・効果音の動きを変えないことを優先する）
- 環境変数 `VOICE_WORKER_ENABLED`（既定 `true`）が `false` なら作業者を始めない。テストでは `false` にする

## 4. プロジェクトの利用（変更）

- `features` に `voice` を加える（`{"chat": true, "image": false, "rag": true, "image_search": true, "model3d": true, "sound": true, "voice": true}`）。プロジェクトの作成・変更（`20_api_auth_user_project.md` の「5.」）の `features` でも受け付ける。省略したら今の値のまま（作成では `false`）
- 操作ログ（`admin.project.create`・`admin.project.update`）の `features` にも入る

## 5. ボイスの生成

すべて `/api/projects/{project_id}/` の下に置く。

### 共通の確認（この順で行う）

効果音と同じ（`27_api_sound.md` の「5.」）。3. の確認は「プロジェクトでボイスが有効」（違えば 403「この機能はこのプロジェクトでは使えません」）。

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/voices` | 使える声の一覧（`voice` の `GET /voices` をそのまま返す） |
| GET | `/voice-generations` | 自分の生成の一覧（新しい順。`id` の大きい順） |
| POST | `/voice-generations` | 生成を作る（待ちに入れる）。201。生成の情報を返す |
| GET | `/voice-generations/{generation_id}` | 生成の情報 |
| POST | `/voice-generations/{generation_id}/cancel` | 生成を取り消す（本文は `{}`）。200。生成の情報を返す |
| DELETE | `/voice-generations/{generation_id}` | 生成を削除する。204 |
| GET | `/voice-generations/{generation_id}/audio` | 音の取得（FLAC） |

- 一覧はページ分けをしない。音の中身は含めない
- `GET /voices`：`voice` に接続できない・想定しない応答は 503（「ボイスのサービスに接続できません」）

### 生成の情報

```json
{
  "id": 12,
  "status": "completed",
  "queue_position": null,
  "text": "本日の会議は午後三時からです。",
  "voice": "jvnv-F1-jp",
  "style": "Happy",
  "speed": 1.0,
  "style_weight": 1.0,
  "pitch": 1.0,
  "audio_size": 212000,
  "audio_seconds": 4.2,
  "error_message": null,
  "created_at": "2026-12-05T10:00:00Z",
  "started_at": "2026-12-05T10:00:02Z",
  "finished_at": "2026-12-05T10:00:09Z"
}
```

| 項目 | 内容 |
|---|---|
| `status`・`queue_position`・`error_message`・`started_at`・`finished_at` | 画像生成・効果音と同じ。`queue_position` はボイスの生成だけを数える |
| `audio_size`・`audio_seconds` | `completed` のときだけ、音（FLAC）の大きさ（バイト）と長さ（秒。小数第 1 位に四捨五入する。`08_backend_additions.md` の「14.」の②）。ほかの状態では `null` |

### 作成：`POST /voice-generations`

```json
{
  "text": "本日の会議は午後三時からです。",
  "voice": "jvnv-F1-jp",
  "style": "Happy",
  "speed": 1.0,
  "style_weight": 1.0,
  "pitch": 1.0
}
```

| 項目 | 決まり（違えば 422） |
|---|---|
| `text` | 1〜300 文字。空白だけは 422。NUL 文字は 422。改行は使える（行ごとに分けて読み、間に 0.5 秒の無音が入る） |
| `voice` | 1〜100 文字 |
| `style` | 1〜50 文字 |
| `speed` | 0.5〜2.0。省略したら 1.0 |
| `style_weight` | 0.0〜10.0。省略したら 1.0 |
| `pitch` | 0.7〜1.3。省略したら 1.0 |

- `speed`・`style_weight`・`pitch` は小数第 1 位まで（効果音の `seconds` と同じ決まり。0.1 の倍数でなければ 422、浮動小数の誤差は丸めて受け付ける、整数も受け付ける）
- 声とスタイルは、`voice` の `GET /voices` で確かめる。声がなければ 400（「声「○○」が見つかりません」）、スタイルがなければ 400（「声「○○」にスタイル「○○」がありません」）、`voice` に接続できなければ 503（「ボイスのサービスに接続できません」）
- 自分の `queued`・`running` のボイスの生成が、すべてのプロジェクトを通して 3 件あるときは 409（「生成の待ちは 3 件までです。終わるまで待ってください」）。画像生成・効果音の 3 件とは別に数える。ユーザーの行をロックしてから数える（効果音と同じ）
- 確認の順番：共通の確認 → 422 → 400・503（声の確認。ユーザーの行をロックする前に行う） → 409
- 201 で、`queued` の生成の情報を返す

### 取り消し・削除

効果音と同じ。違うのは、`running` の取り消しで ComfyUI に取り消しを送る代わりに、何も送らないこと（「3.」の取り消し）。

### 音の取得：`GET /voice-generations/{generation_id}/audio`

効果音と同じ（`completed` でなければ 404「音が見つかりません」。`Content-Type: audio/flac`。`Cache-Control` は `IMMUTABLE_FILE_CACHE_CONTROL`。`Content-Disposition` は付けない）。

## 6. エラーのメッセージ（追加）

効果音の表（`27_api_sound.md` の「6.」）と同じ文言に、次を足す。

| 場面 | ステータス | メッセージ |
|---|---|---|
| 声がない | 400 | 声「○○」が見つかりません |
| スタイルがない | 400 | 声「○○」にスタイル「○○」がありません |
| `voice` に接続できない | 503 | ボイスのサービスに接続できません |

## 7. 操作ログ（追加）

`24_api_usage_audit.md` の「4.」の表に足す。

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `voice.generation.create` | ボイスの生成の作成 | 対象 | voice_generation | `{"voice", "style", "text_length"}` |
| `voice.generation.cancel` | ボイスの生成の取り消し | 対象 | voice_generation | `{}` |
| `voice.generation.delete` | ボイスの生成の削除 | 対象 | voice_generation | `{}` |

- 文章は入れない（文字数 `text_length` だけ。本人だけが見られるデータのため）
- `target_type` に `voice_generation` を足す（`34_data_usage_audit.md`）。操作ログの画面（`15_screen_usage_audit.md`）の操作の名前・対象の表示・操作の種類の絞り込み（「ボイス」（`voice.`））にも足す
- 声の一覧・音の取得は記録しない。作業者の処理も記録しない

## 8. レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/projects/{id}` | ー | `ProjectResponse`（`features` に `voice` を追加） |
| `GET .../voices` | ー | `list[VoiceInfo]`（`name`・`styles`） |
| `GET .../voice-generations` | ー | `list[VoiceGeneration]` |
| `POST .../voice-generations` | `VoiceGenerationCreateRequest` | `VoiceGeneration` |
| `GET .../voice-generations/{id}` | ー | `VoiceGeneration` |
| `POST .../voice-generations/{id}/cancel` | `VoiceGenerationCancelRequest`（項目なし） | `VoiceGeneration` |
| `GET .../voice-generations/{id}/audio` | ー | `audio/flac`（OpenAPI には `responses` の 200 に書く） |

## 9. 実装の置き場所とテスト

### backend

- `voice` の呼び出しは `app/services/voice_client.py`（`VoiceClient`。httpx2）
- 作業者は `app/services/voice_worker.py`、生成の保存・一覧は `app/services/voice_generations.py`、API は `app/api/routes/voice.py`
  - 実装で決めた点（`feature/11-voice-api`）：声の一覧と生成の API は、1 つのルーター（`/projects/{project_id}` の下）に置いた。作業者が使う共通の処理（`refactor/11` で `comfyui_jobs.py` から `generation_jobs.py` へ分けた）は `08_backend_additions.md` の「8.」。作成の API は、`voice` に声の一覧を問い合わせる前に DB のトランザクションを終え、生成の行は新しいセッションで作る（`voice` を待つ間に DB の接続を持ち続けないため）
  - `voice` に送る時間の上限：接続は 5 秒、声の一覧は 10 秒、生成は 600 秒。声の一覧で時間切れになったときは、接続できないときと同じく 503 にする
- 1 人 3 件の上限・状態の値は、今の共通の置き場所（`app/services/generations.py`・`app/models/generation.py`）を使う
- テストでは `VoiceClient` を偽物に差し替える。本物の `voice` は自動のテストでは呼ばない

確かめること：

- 共通の確認（401・非メンバーの 404・ボイスが無効の 403・ほかのユーザーの生成の 404・削除した生成の 404）、入力の 422、声・スタイルがないときの 400、`voice` に接続できないときの 503、3 件の 409（画像生成・効果音の待ちとは別に数える）、省略したときの既定値、`queue_position` の数え方、一覧の並び
- 取り消し・削除、完了していない生成の音の 404、音が FLAC で返ること
- 作業者：`completed` と音・長さの保存、`voice` のエラーごとの `error` と理由、接続できない・時間切れの `error`、途中で取り消された生成の音を保存しないこと、起動時に `running` を `error` にすること

### `voice`

- ディレクトリ：`voice/app/main.py`（API）、`app/voices.py`（声の一覧、BERT・声の読み込みと保持）、`app/synth.py`（生成と FLAC への変換）、`app/config.py`、`tests/`、`Dockerfile`、`pyproject.toml`
  - 実装で決めた点（`feature/11-voice-runner`）：`app/voices.py` は声の一覧と探す処理だけにし、BERT・声の読み込みと保持は `app/synth.py` の `Synthesizer` に置いた（読み込みは生成の流れの一部のため）。Style-Bert-VITS2 を呼ぶ部分は `StyleBertVits2Engine` にまとめ、テストでは偽物に差し替える
- テスト：モデルを読み込まずに動かせるよう、生成の部分（`TTSModel`）を差し替える。声の一覧（ファイルがそろわないフォルダ・名前の決まりに合わないフォルダを無視する）、エラーの `code`、入力の 422、FLAC への変換を確かめる。コマンドは `docker compose exec voice pytest` など、README.md の「テスト・静的チェック」に足す
- 本物のモデルでの確認は、作業の「④ 検証」で行う：画面から声を作って再生・ダウンロードできること、声・スタイル・速さ・強さ・高さを変えて音が変わること、生成中の取り消し、`voice` を止めたときのエラー

### 作業ブランチ

| 作業ブランチ | 内容 |
|---|---|
| `feature/11-voice-runner` | `voice` のコンテナ（「2.」）、docker-compose.yml、`scripts/setup-models.ps1`、`.env.example` |
| `feature/11-voice-api` | backend の API・作業者・マイグレーション（「3.」〜「9.」、`38_data_voice.md`） |
| `feature/11-voice-screen` | 画面と README（`1A_screen_voice.md`） |
| `feature/11-voice-operations` | 手順書（`docs/operations.md`）とバックアップ（`07_backup.md`） |
