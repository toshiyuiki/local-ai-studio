# 23. API：画像生成モデル・LoRA の管理・画像生成

> ステータス：たたき台（2026-11-20 作成）

フェーズ5で作る API の仕様。テーブルの定義は `33_data_image.md`、画面は `14_screen_image.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に従う。LLM の許可の API（`21_api_llm_chat.md` の「3.」）と同じ形のところは、違うところだけを書く。

## 1. 決定事項（`feature/5-image-spec`、2026-11-20）

| 項目 | 決定 | 理由 |
|---|---|---|
| 生成画像の共有（`00_overview.md` の Q4） | 共有しない。生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる。管理者も、ほかのユーザーの画像は見られない | チャット履歴と同じ考え方（`40_auth_permission.md` の「6.」）。権限の確認をチャットと同じ形にできる。共有は必要になったら追加する |
| 画面への伝え方 | ジョブの方式。生成の API はジョブを保存してすぐ返し、画面は 2 秒ごとに状態を取り直す（「6.」）。ステップごとの進捗は出さない | CPU では1枚に 34〜76 秒かかり、待ちを含めると数分になるため、NDJSON で接続を持ち続ける形は合わない。画面を離れても生成を続けられる。LCM-LoRA の 4 ステップでは、ステップの進捗はほとんど役に立たない |
| ComfyUI の呼び出し | backend の中の1つの作業者が、待っているジョブを古い順に1件ずつ ComfyUI の `POST /prompt` に送り、`GET /history/{prompt_id}` を 1 秒ごとに確かめる。WebSocket は使わない（「5.」） | ライブラリを増やさずに済む（httpx2 だけ）。重い処理は1件ずつ順に実行する方針（`01_architecture.md` の「5.」）に合う |
| ワークフロー | JSON のファイルは置かず、backend のコードで組み立てる（「5.」）。画像は ComfyUI の `PreviewImage` で一時フォルダに出し、backend が取り出して DB に保存する | LoRA の数によってノードのつなぎ方が変わるため。ComfyUI の output フォルダに画像を残さないため（一時フォルダは ComfyUI の起動時に消える） |
| 画像の保存場所 | DB（`bytea` の列）。画像の情報と同じトランザクションで保存・削除する | ファイルと DB の食い違いが起きない。テストもテスト用 DB だけで済む。利用者が 2〜3 人のモックなら DB の大きさも問題にならない（512×512 の PNG は1枚 約 0.4MB） |
| サンプラー | `lcm` と `euler` から選ぶ。スケジューラーは backend が決める（`lcm` は `sgm_uniform`、`euler` は `normal`） | LCM-LoRA を使うときは `lcm`・4 ステップ・CFG 1.5、使わないときは `euler`・20 ステップ程度が要るため、両方を試せるようにする |
| モデル・LoRA の管理の範囲 | ComfyUI にあるファイルの一覧と、プロジェクトごとの許可だけ。追加・削除は、`data/comfyui/models/` にファイルを置くか、`scripts/setup-models.ps1` で行う | LLM と同じ（`21_api_llm_chat.md` の「1.」） |
| ComfyUI の呼び出しのテスト | 偽物に差し替える。本物の ComfyUI は手動の動作確認だけで使う（「9.」） | Ollama と同じ考え方。生成に時間がかかり、結果も確かめられないため |

## 2. ComfyUI との接続

| 項目 | 内容 |
|---|---|
| 接続先 | 環境変数 `COMFYUI_BASE_URL`（既定 `http://comfyui:8188`） |
| 画像生成モデルの一覧 | ComfyUI の `GET /models/checkpoints`（ファイル名の配列） |
| LoRA の一覧 | ComfyUI の `GET /models/loras`（同上） |
| 生成の依頼 | `POST /prompt`（`{"prompt": ワークフロー, "client_id": ...}`）。返ってくる `prompt_id` を保存する |
| 完了の確認 | `GET /history/{prompt_id}`。まだ終わっていなければ空のオブジェクトが返る |
| 画像の取り出し | `GET /view?filename=...&subfolder=...&type=temp` |
| 取り消し | `POST /queue`（`{"delete": [prompt_id]}`）で ComfyUI の待ちから外し、`POST /interrupt`（`{"prompt_id": ...}`）で実行中なら止める。`/interrupt` は実行中のものにしか効かないため、両方を送る（backend の再起動の前の生成が ComfyUI に残っていて、待ちに入っていることがある） |
| 履歴の後片付け | 画像を取り出したら `POST /history`（`{"delete": [prompt_id]}`）で ComfyUI の履歴から消す |
| タイムアウト | 接続は 5 秒、読み込みは 30 秒（どの呼び出しもすぐ返るため。生成を待つのは「5.」の確認の繰り返しで行う） |

- ComfyUI を呼ぶのは、この backend だけとする（ComfyUI の画面から直接生成すると、待ちの順番や取り消しが狂うことがある。開発中の確認は除く）
- モデル名・LoRA 名は、ComfyUI が返すファイル名をそのまま使う（例：`v1-5-pruned-emaonly-fp16.safetensors`）。サブフォルダに置いたファイルは `sub/x.safetensors` の形になる

## 3. 画像生成モデル・LoRA の管理（管理者）

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/admin/image-models` | ComfyUI にある画像生成モデル（チェックポイント）の一覧 |
| GET | `/api/admin/projects/{project_id}/image-models` | プロジェクトで許可している画像生成モデルの一覧 |
| PUT | `/api/admin/projects/{project_id}/image-models` | プロジェクトで許可する画像生成モデルをまとめて設定する |
| GET | `/api/admin/loras` | ComfyUI にある LoRA の一覧 |
| GET | `/api/admin/projects/{project_id}/loras` | プロジェクトで許可している LoRA の一覧 |
| PUT | `/api/admin/projects/{project_id}/loras` | プロジェクトで許可する LoRA をまとめて設定する |

### 一覧：`GET /api/admin/image-models`・`GET /api/admin/loras`

```json
[{ "name": "v1-5-pruned-emaonly-fp16.safetensors", "project_count": 2 }]
```

- `name`：ComfyUI が返すファイル名。`project_count`：そのモデル（LoRA）を許可しているプロジェクトの数（アーカイブしたものも含む）
- 並び順は名前の順（LLM の一覧と同じく、文字のコードポイントの順）。大きさ・日時は、ComfyUI の一覧の API が返さないため出さない
- ComfyUI に接続できない・タイムアウト・エラー・想定しない応答のときは 503（「ComfyUI に接続できません」）

### 許可の一覧・設定

LLM の許可（`21_api_llm_chat.md` の「3.」とその「実装で決めた点」）と同じ決まりにする。違うところ：

- 許可の一覧の形：`[{"name": "...", "created_at": "..."}]`
- 設定の本文：`{"names": [...]}`（0〜50件、各 1〜200 文字）
- 新しく許可するものが ComfyUI の一覧にないときは 400
  - 画像生成モデル：「ComfyUI にないモデルは許可できません：○○」
  - LoRA：「ComfyUI にない LoRA は許可できません：○○」
- ComfyUI に接続できないときは 503（「ComfyUI に接続できません」）。許可を外すだけ・今の許可を残すだけのときは、ComfyUI を呼ばない
- 同時の設定と重なったときは 409（「ほかの変更と重なりました。もう一度保存してください」）
- 許可を外しても、そのモデル・LoRA で作った生成と画像は残る

### 実装で決めた点（`feature/5-image-models`、2026-11-20）

- ComfyUI の一覧（`/models/checkpoints`・`/models/loras`）が配列でない・文字列でない要素がある・404 などのエラーの応答のときも、接続できないときと同じく 503 にする。同じ名前が重なっていたら1つにまとめ、名前の順（Python の `sorted` による文字のコードポイントの順）に並べる。許可の一覧と `GET /api/projects/{project_id}` の `image_models`・`loras` は DB の照合順序による順のため、大文字・小文字や記号を含む名前では並びが違うことがある（LLM と同じ）
- 新しく許可するものは、それぞれの一覧で確かめる（LoRA のファイル名を画像生成モデルとして許可しようとすると 400）。`project_count` も画像生成モデルと LoRA で別々に数える
- 画像生成モデルと LoRA の許可は、同じ処理（`app/services/image_models.py`。テーブルを引数で受け取る）で取得・設定する。そのため、2つのテーブルの名前の列（`model_name`・`lora_name`）は、Python では同じ `name` で読む
- API から ComfyUI を呼ぶときの共通の処理（`app/api/comfyui.py` の `call_comfyui_or_503`）は、呼ぶ関数を引数で受け取る（一覧が2つあるため）
- 許可の設定の決まり（重なった名前をまとめる、プロジェクトの行をロックして置き換える、ロックのあとに読み直した許可で確かめていないものを追加することになったら 409、残した許可の日時を変えない、`updated_at` を変えない）は、LLM の許可と同じ

## 4. プロジェクトの利用（変更）

### `GET /api/projects/{project_id}` に `image_models`・`loras` を追加

```json
{
  "id": 1,
  "name": "サンプルプロジェクト",
  "description": "説明",
  "features": { "chat": true, "image": true, "rag": false },
  "llm_models": ["qwen2.5:0.5b"],
  "knowledge_bases": [],
  "image_models": ["v1-5-pruned-emaonly-fp16.safetensors"],
  "loras": ["lcm-lora-sdv1-5.safetensors"]
}
```

- `image_models`・`loras`：プロジェクトで許可している名前（名前の順。DB の照合順序による順）。DB の許可をそのまま返し、ComfyUI は呼ばない（`llm_models` と同じ）
- 画像生成が無効なプロジェクトでも返す

## 5. 生成の作業者

backend の起動時（lifespan）に、裏で動く作業（asyncio のタスク）を1つ始め、終了時に止める（埋め込みの作業者と同じ。`22_api_rag.md` の「4.」）。

1. 起動したときに、`running` の生成を `error`（「生成が中断されました」）にする。前回、途中で止まったもの。待ちに戻すと、ComfyUI に残っている同じ生成と二重に動くおそれがあるため、やり直さない
2. `queued` の生成を ID の古い順に1件取り出し、`running` にして `started_at` を入れる（行をロックして取り出す）
3. ComfyUI の一覧（`/models/checkpoints`・`/models/loras`）で、使うモデル・LoRA のファイルがあるかを確かめる
4. ワークフロー（下記）を組み立てて `POST /prompt` に送り、`prompt_id` を保存する
5. `GET /history/{prompt_id}` を 1 秒ごとに確かめる。結果が返ったら、`PreviewImage` のノードの出力の画像を `GET /view` で取り出す
6. 生成の行をロックし、まだ `running` のままなら、画像（`generated_images`）をまとめて保存し、`completed` にして `finished_at` を入れる。取り消されていた（`canceled`）なら、画像は保存しない
7. ComfyUI の履歴から消す（`POST /history`。失敗しても生成の結果には影響させない）
8. 失敗したら `error` にし、`error_message` に理由を入れて、`finished_at` を入れる
9. 次の生成へ進む。`queued` の生成がなければ 2 秒待ってから確かめ直す

| 失敗の理由 | `error_message` |
|---|---|
| ComfyUI に接続できない・タイムアウト | ComfyUI に接続できません |
| モデルのファイルが ComfyUI にない（「3.」） | 画像生成モデル「○○」が ComfyUI にありません |
| LoRA のファイルが ComfyUI にない（「3.」） | LoRA「○○」が ComfyUI にありません |
| 生成を始めてから 30 分たっても終わらない | 時間内に生成が終わりませんでした（ComfyUI に取り消し（「2.」）を送る） |
| そのほか（`/prompt` が 400、ComfyUI の実行のエラー、画像がない、想定しない応答・例外） | 画像を生成できませんでした（想定しない例外はログに出す） |

- 作業者は1つだけなので、生成は1件ずつ、すべてのユーザーを通して作った順に処理される
- 確かめている途中で、生成が取り消された（`canceled` になった）ことに気づいたら、待つのをやめて次へ進む
- 生成を作ったあとに、プロジェクトでモデル・LoRA の許可が外された・画像生成が無効になった・メンバーから外れた、という変化は、作業者では確かめない（作るときに確かめたものとして、そのまま生成する）
- ComfyUI を待つ間は、DB のトランザクションを終えておく（`08_backend_additions.md` の「2.」と同じ）
- 環境変数 `IMAGE_WORKER_ENABLED`（既定 `true`）が `false` なら作業者を始めない。テストでは `false` にし、1件を処理する関数を直接呼んで確かめる

### ワークフロー

| ノード | 入力 |
|---|---|
| `CheckpointLoaderSimple` | `ckpt_name`：モデル名 |
| `LoraLoader`（LoRA の数だけ、選んだ順につなぐ） | `lora_name`、`strength_model` と `strength_clip`：どちらも LoRA の強さ |
| `CLIPTextEncode`（2つ） | プロンプト、ネガティブプロンプト |
| `EmptyLatentImage` | `width`・`height`・`batch_size`（枚数） |
| `KSampler` | `seed`、`steps`、`cfg`、`sampler_name`、`scheduler`（`lcm` なら `sgm_uniform`、`euler` なら `normal`）、`denoise`：1.0 |
| `VAEDecode` | |
| `PreviewImage` | 一時フォルダ（`type` が `temp`）に PNG を出す |

- 組み立ては、DB・ComfyUI に依存しない関数にし（`app/services/image_workflow.py`）、単体でテストする
- 枚数が2枚以上のときは、1つのシードで `batch_size` の枚数をまとめて作る（画像ごとに違う絵になる）

## 6. 画像生成

すべて `/api/projects/{project_id}/` の下に置く（生成は `image-generations`、画像は `generated-images` の下。下の表のパスはその後ろの部分）。

### 共通の確認（この順で行う）

| 順 | 確認 | 違うとき |
|---|---|---|
| 1 | ログインしている | 401 |
| 2 | プロジェクトのメンバーで、アーカイブされていない（管理者も同じ） | 404（「プロジェクトが見つかりません」） |
| 3 | プロジェクトで画像生成が有効 | 403（「この機能はこのプロジェクトでは使えません」）。無効にしたあとは、過去の生成も見られない |
| 4 | 生成がこのプロジェクトの自分の生成で、削除されていない（パスに生成の ID があるとき） | 404（「生成が見つかりません」）。ほかのユーザーの生成も 404 |

- 生成・画像の ID が 1〜bigint の最大値の外なら 422

### 生成の情報

```json
{
  "id": 30,
  "status": "completed",
  "queue_position": null,
  "prompt": "a cute cat sitting on a desk, illustration",
  "negative_prompt": "blurry, low quality",
  "model": "v1-5-pruned-emaonly-fp16.safetensors",
  "loras": [{ "name": "lcm-lora-sdv1-5.safetensors", "strength": 1.0 }],
  "width": 512,
  "height": 512,
  "sampler": "lcm",
  "steps": 4,
  "cfg": 1.5,
  "seed": 42,
  "batch_size": 1,
  "images": [{ "id": 101, "index": 0 }],
  "error_message": null,
  "created_at": "2026-11-20T10:00:00Z",
  "started_at": "2026-11-20T10:00:05Z",
  "finished_at": "2026-11-20T10:00:45Z"
}
```

| 項目 | 内容 |
|---|---|
| `status` | `queued`（待ち）、`running`（生成中）、`completed`（完了）、`error`（失敗）、`canceled`（取り消した） |
| `queue_position` | `queued` のときだけ、自分より先にある `queued`・`running` の生成の数（ほかのユーザーの分も数える。0 なら次に始まる）。ほかの状態では `null` |
| `seed` | 作るときに省略したら、backend が決めた値 |
| `images` | `completed` のときだけ。`index` の順（0 から）。画像は「画像の取得」の API で取り出す。ほかの状態では空の配列 |
| `error_message` | `error` のときだけ |
| `started_at`・`finished_at` | 生成を始めた・終わった（完了・失敗・取り消し）日時。まだなら `null`。`queued` のまま取り消したときは `started_at` は `null` |

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/image-generations` | 自分の生成の一覧（新しい順。`id` の大きい順） |
| POST | `/image-generations` | 生成を作る（待ちに入れる）。201。生成の情報を返す |
| GET | `/image-generations/{generation_id}` | 生成の情報 |
| POST | `/image-generations/{generation_id}/cancel` | 生成を取り消す（本文は `{}`）。200。生成の情報を返す |
| DELETE | `/image-generations/{generation_id}` | 生成を削除する。204 |
| GET | `/generated-images/{image_id}` | 画像の取得（PNG） |

- 一覧はページ分けをしない（`20_api_auth_user_project.md` の「1.」）。画像の中身は含めない（画面は `<img>` で1枚ずつ取り出す）

### 作成：`POST /image-generations`

```json
{
  "prompt": "a cute cat sitting on a desk, illustration",
  "negative_prompt": "blurry, low quality",
  "model": "v1-5-pruned-emaonly-fp16.safetensors",
  "loras": [{ "name": "lcm-lora-sdv1-5.safetensors", "strength": 1.0 }],
  "width": 512,
  "height": 512,
  "sampler": "lcm",
  "steps": 4,
  "cfg": 1.5,
  "seed": null,
  "batch_size": 1
}
```

| 項目 | 決まり（違えば 422。ただし `model`・`loras` の許可は 400） |
|---|---|
| `prompt` | 1〜1000 文字。空白だけは 422。NUL 文字は 422 |
| `negative_prompt` | 0〜1000 文字。省略したら空。NUL 文字は 422 |
| `model` | プロジェクトで許可している画像生成モデル（`image_models`）のどれか。違えば 400（「このモデルはこのプロジェクトでは使えません」） |
| `loras` | 0〜3 件。省略したら空。同じ LoRA を2回選んだら 422。各 `name` はプロジェクトで許可している LoRA（`loras`）のどれか。違えば 400（「この LoRA はこのプロジェクトでは使えません：○○」）。`strength` は −2.0〜2.0 |
| `width`・`height` | 512×512、512×768、768×512 のどれか |
| `sampler` | `lcm` か `euler` |
| `steps` | 1〜30 の整数 |
| `cfg` | 1.0〜10.0 |
| `seed` | 0〜4294967295 の整数か `null`。`null`・省略なら backend が乱数で決める |
| `batch_size` | 1〜4 の整数 |

- `strength`・`cfg` は、小数第2位・第1位で丸めて保存する（`33_data_image.md` の列の型）
- 自分の `queued`・`running` の生成が、すべてのプロジェクトを通して 3 件あるときは 409（「生成の待ちは 3 件までです。終わるまで待ってください」）。CPU で動かすため、1人が待ちを埋めないようにする
- 確認の順番：共通の確認 → 422 → 400 → 409
- 201 で、`queued` の生成の情報を返す。生成は作業者が順に始める（「5.」）

### 取り消し：`POST /image-generations/{generation_id}/cancel`

- `queued` のとき：`canceled` にして `finished_at` を入れる
- `running` のとき：`canceled` にして `finished_at` を入れ、`comfyui_prompt_id` が入っていれば ComfyUI に取り消し（「2.」の `POST /queue` と `POST /interrupt`）を送る。ComfyUI に接続できなくても、取り消しは成功にする（作業者は `canceled` に気づいて待つのをやめ、結果を保存しない）
- ほかの状態のときは 409（「待ち・生成中の生成だけ取り消せます」）
- 生成の行をロックしてから状態を変える（作業者が完了を保存するのとぶつからないようにする）

### 削除：`DELETE /image-generations/{generation_id}`

- 行に削除した日時（`deleted_at`）を入れるだけで、生成と画像のデータは残す（チャットの会話と同じ。`40_auth_permission.md` の Q2・Q5）。削除した生成と、その画像は、どの API からも 404 になる
- `queued`・`running` の生成は削除できない。409（「生成中は削除できません。取り消してから削除してください」）

### 画像の取得：`GET /generated-images/{image_id}`

- 共通の確認の 1〜3 のあと、画像が、このプロジェクトの自分の削除していない生成の画像であることを確かめる。違えば 404（「画像が見つかりません」）
- 200。`Content-Type: image/png`、本文は PNG のバイト列
- `Cache-Control: private, max-age=86400`（画像は変わらないため、ブラウザに1日持たせる）。ログアウトしても、同じブラウザのキャッシュには1日残る（画像の ID は使い回さないため、ほかの人の画像が見えることはない）

### 実装で決めた点（`feature/5-image-gen`、2026-11-20）

作業者（「5.」）：

- `/prompt` の `client_id` は固定の値（`local-ai-studio-backend`）にする。WebSocket を使わないため
- ComfyUI の呼び出しの失敗は2つに分ける。接続できない・タイムアウトは `ComfyUIUnavailableError`（「ComfyUI に接続できません」）、エラーの応答（`/prompt` の 400 を含む）・想定しない形の応答は `ComfyUIError`（「画像を生成できませんでした」）
- 履歴の `status.status_str` が `success` で、`status.completed` が true なら成功とする。成功でも `PreviewImage` のノードの画像がなければ `error`。画像の数が `batch_size` と違っても、あるだけ保存する
- `/prompt` に送ってから `prompt_id` を保存するまでの間に取り消されると、取り消しの API は ComfyUI に取り消しを送れない。そのため作業者は、行をロックして `prompt_id` を保存するときに `canceled` になっていたら、自分で ComfyUI に取り消しを送る
- 結果を受け取ったら、成功・失敗のどちらでも ComfyUI の履歴から消す
- `/prompt` に送ったあと、結果を受け取るまでに失敗したとき（時間切れ、結果の確認で接続できない・エラー、DB のエラー）は、ComfyUI に取り消しを送り、履歴も消す（ComfyUI に生成を残すと、次の生成が待たされるため）。一時的に接続が切れたときも、待ち続けずに `error` にする
- 30 分は、作業者が生成を取り出した時（`started_at`）から数える
- DB のエラーで `error` も保存できないときは、例外をループに投げる。生成は `running` のまま残り、次の起動で `error`（「生成が中断されました」）になる

生成の API（「6.」）：

- 3 件の上限は、作るときにユーザーの行をロック（`FOR NO KEY UPDATE`）してから数える。同じユーザーが同時に作っても上限を超えないようにするため
- 許可していない LoRA が複数あるときは、400 のメッセージの「：」のあとに、その名前を選んだ順に「、」でつなぐ
- `model`・LoRA の `name` には、長さ・NUL 文字の決まりを付けない（許可していないものはすべて 400 になるため）。LoRA の `strength` がないときは 422
- `cfg` は小数第1位に丸めて保存し、応答では数値（float）で返す。`strength` は小数第2位に丸める
- 取り消し・削除では、パスの依存関係で生成を確かめたあと、サービスでもう一度、行をロックして確かめる
- 作成の 201 の応答にも `queue_position` を入れる

## 7. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| ComfyUI に接続できない（管理者の API） | 503 | ComfyUI に接続できません |
| ComfyUI にないモデルを許可しようとした | 400 | ComfyUI にないモデルは許可できません：○○ |
| ComfyUI にない LoRA を許可しようとした | 400 | ComfyUI にない LoRA は許可できません：○○ |
| 画像生成モデル・LoRA の許可の設定が、同時のほかの設定と重なった | 409 | ほかの変更と重なりました。もう一度保存してください |
| 画像生成が無効なプロジェクト | 403 | この機能はこのプロジェクトでは使えません |
| 生成がない（ほかのユーザーの生成・削除した生成も） | 404 | 生成が見つかりません |
| 画像がない（ほかのユーザーの画像・削除した生成の画像も） | 404 | 画像が見つかりません |
| 許可していないモデルで生成しようとした | 400 | このモデルはこのプロジェクトでは使えません |
| 許可していない LoRA で生成しようとした | 400 | この LoRA はこのプロジェクトでは使えません：○○ |
| 待ち・生成中の生成が 3 件ある | 409 | 生成の待ちは 3 件までです。終わるまで待ってください |
| 待ち・生成中でない生成を取り消そうとした | 409 | 待ち・生成中の生成だけ取り消せます |
| 待ち・生成中の生成を削除しようとした | 409 | 生成中は削除できません。取り消してから削除してください |

## 8. レスポンス・リクエストの型の名前（Pydantic）

frontend の型（`types.gen.ts`）の名前になるため、並行で作る前に決めておく。

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/admin/image-models` | ー | `list[AdminImageModel]` |
| `GET /api/admin/projects/{id}/image-models` | ー | `list[ProjectImageModel]` |
| `PUT /api/admin/projects/{id}/image-models` | `ProjectImageModelsUpdateRequest` | `list[ProjectImageModel]` |
| `GET /api/admin/loras` | ー | `list[AdminLora]` |
| `GET /api/admin/projects/{id}/loras` | ー | `list[ProjectLora]` |
| `PUT /api/admin/projects/{id}/loras` | `ProjectLorasUpdateRequest` | `list[ProjectLora]` |
| `GET /api/projects/{id}` | ー | `ProjectResponse`（`image_models: list[str]`・`loras: list[str]` を追加） |
| `GET .../image-generations` | ー | `list[ImageGeneration]` |
| `POST .../image-generations` | `ImageGenerationCreateRequest` | `ImageGeneration` |
| `GET .../image-generations/{id}` | ー | `ImageGeneration` |
| `POST .../image-generations/{id}/cancel` | `ImageGenerationCancelRequest`（項目なし） | `ImageGeneration` |
| `GET .../generated-images/{id}` | ー | `image/png`（OpenAPI には `responses` の 200 に `image/png` として書く） |

- LoRA と強さの組の型は `ImageGenerationLora`（`{name, strength}`）、画像の型は `GeneratedImage`（`{id, index}`）
- `status`・`sampler` は文字列の列挙（`Literal`）にし、frontend の型でも選択肢が分かるようにする

## 9. 実装の置き場所とテスト

- ComfyUI の呼び出しは、`app/services/comfyui.py` の `ComfyUIClient`（モデル・LoRA の一覧、生成の依頼、履歴の確認、画像の取り出し、取り消し、履歴の後片付け）にまとめ、FastAPI の依存関係（`get_comfyui_client`）で受け取る
- 生成の作業者は `app/services/image_worker.py`。「待っている生成を1件処理する」関数と、それを繰り返すループに分ける。確認の間隔（1 秒）・上限の時間（30 分）は、テストで短くできるよう引数で渡す
- API のテストでは、`app.dependency_overrides` で `ComfyUIClient` を偽物に差し替える。偽物は、一覧を返す・接続できない・生成が成功する（決めたバイト列を画像として返す）・ComfyUI のエラー・いつまでも終わらない、を選べるようにする
- `ComfyUIClient` 自体のテストは、httpx2 の `MockTransport` で ComfyUI の応答をまねて確かめる
- 本物の ComfyUI は、自動のテストでは呼ばない。作業の「④ 検証」で、画面から LCM-LoRA を使って 512×512 の画像を生成できること、生成中の取り消しを確かめる

確かめること：

- 管理：一覧（`project_count`）、ComfyUI に接続できないときの 503、許可の置き換え、ComfyUI にないものの 400、外すだけなら ComfyUI を呼ばないこと、一般ユーザーの 403
- プロジェクトの情報：`image_models`・`loras` が許可の一覧になること
- 生成：共通の確認（401・非メンバーの 404・画像生成が無効の 403・ほかのユーザーの生成の 404・削除した生成の 404）、入力の 422、許可していないモデル・LoRA の 400、3 件の 409、シードを省略したときに値が入ること、`queue_position` の数え方、一覧の並び
- 取り消し・削除：`queued`・`running` の取り消し（`running` では ComfyUI に取り消しを送る）、ほかの状態の 409、生成中の削除の 409、削除した生成の画像の 404
- 画像の取得：PNG が返ること、ほかのユーザーの画像の 404
- 作業者：ワークフローの組み立て（LoRA の 0・1・3 件、サンプラーとスケジューラー）、`completed` と画像の保存、ファイルがないときの `error` と理由、ComfyUI のエラー・時間切れの `error`、途中で取り消された生成の画像を保存しないこと、起動時に `running` を `error` にすること
