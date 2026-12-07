# 27. API：効果音

> ステータス：たたき台（2026-12-05 作成）

フェーズ10で作る API の仕様。テーブルの定義は `37_data_sound.md`、画面は `19_screen_sound.md` を参照。画像生成（`23_api_image.md`）と同じ作りにし、違う点を中心に書く。

## 1. 決定事項（`feature/10-spec`、2026-12-05）

| 項目 | 決定 | 理由 |
|---|---|---|
| 作り方 | 今の comfyui で、Stable Audio Open 1.0 を使う。ComfyUI に最初からあるノードだけで作れる（「4.」） | 試しで、CPU でも動くことを確かめた（「1.」の試しの結果）。新しいコンテナが要らない |
| モデル | 1 つに固定する。ファイル名は環境変数（`SOUND_MODEL`・`SOUND_TEXT_ENCODER`）で決める。管理者の画面でのモデルの一覧・プロジェクトごとの許可は作らない。プロジェクトでは機能の有効・無効だけを切り替える（3D モデルと同じ） | 使えるモデルが 1 つしかなく、一覧と許可を作っても得るものが少ない |
| 入力の言語 | 英語で入力する。日本語は送れるが、モデルがほとんど読めない（画面で注意を出す。`19_screen_sound.md`） | 文章の読み取り（T5）が英語だけに対応している。翻訳（LLM）は、時間と誤訳が加わるため、行わない |
| 長さ | 0.1〜10.0 秒（0.1 秒刻み）。画面の最初の値は 0.5 秒（`feature/10-sound-seconds` でユーザーが決めた。2026-12-05。はじめは 1〜10 秒の整数だった） | 効果音の多くは数秒で足りる。クリック音など 1 秒より短い音も作れるようにする。CPU で 10 秒・25 ステップに約 140 秒かかり、これより長いと、ほかの人の生成を長く待たせる。1 秒より短い音の作り方は「4.」の「ワークフロー」 |
| ステップ数 | 既定 25、10〜50 で変えられる（`00_overview.md` の Q8） | 50 の約半分の時間で、質の差は小さかった。試したい人のために変えられるようにする |
| 共有 | しない。生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も同じ） | 生成画像と同じ（`00_overview.md` の Q4） |
| 画面への伝え方 | 画像生成と同じジョブの方式。作成の API はすぐ返し、画面は 2 秒ごとに状態を取り直す | 1 件に 1〜3 分かかるため |
| 音の保存 | ComfyUI の `PreviewAudio` で一時フォルダに FLAC を出し、backend が取り出して DB（`bytea`）に保存する。形式は FLAC のまま（変換しない） | 生成画像と同じ。FLAC は主なブラウザの `<audio>` で再生できる。10 秒で約 1.3MB |
| ライセンス | Stability AI Community License。効果音の画面と README に説明を入れる（`00_overview.md` の Q7） | モックで個人の作品として扱うため |
| メモリ | 画像生成と同じ comfyui で動かすため、交互に使うと最大 約 13GB になる。対策はしない（`01_architecture.md` の「メモリ不足のおそれ」） | 利用者 2〜3 人のモックで、同時に使わない運用で受け入れる |

### 試しの結果（2026-12-05。参考）

詳細は `data/se-trial/RESULT.md`（Git に含めない）。

- ComfyUI v0.45.2 のままで動いた。モデルは Stable Audio Open 1.0（4.85GB）と T5-base（0.9GB。`google-t5/t5-base` の重みのままで読める）
- 時間（読み込んだあと）：3 秒・25 ステップで 78 秒、4 秒・25 ステップで 88〜108 秒、10 秒・25 ステップで 138 秒。最初の 1 本はモデルの読み込みで 2 分ほど長い
- メモリ：常駐 約 6GB、最大 約 9GB。画像生成と交互に使うと最大 約 13GB
- 音の種類（ノック・ガラス・足音・爆発・クリック・雨）は、どれも説明に近い音になった
- 1 秒より短い音（`feature/10-sound-seconds`、2026-12-05）：「4.」のワークフロー（1 秒で作り、`seconds_total` で長さを伝え、`TrimAudioDuration` で切る）で、0.5 秒（クリック音）が 69 秒、0.3 秒（ノック）が 78 秒、1.5 秒（ガラス）が 122 秒で完了した（25 ステップ。モデルは読み込み済み）。1 秒より短くしても速くはならない

## 2. ComfyUI との接続（追加）

`23_api_image.md` の「2.」の呼び出しを使う。足すのは次の点だけ。

| 項目 | 内容 |
|---|---|
| 文章の読み取りのモデルの一覧 | ComfyUI の `GET /models/text_encoders`（ファイル名の配列） |
| 音の取り出し | `GET /view?filename=...&subfolder=...&type=temp`（画像と同じ）。`PreviewAudio` のノードの出力は `audio` の配列 |

- docker-compose.yml の comfyui に、`./data/comfyui/models/text_encoders:/app/ComfyUI/models/text_encoders` のマウントを足す
- 効果音のモデル（`SOUND_MODEL`）は `checkpoints` に置くため、画像生成モデルの一覧（`GET /api/admin/image-models`）からは、そのファイル名を除く。画像生成モデルとして許可できないようにする（許可しようとしたら、ComfyUI にないものと同じ 400）

## 3. プロジェクトの利用（変更）

- `features` に `sound` を加える（`{"chat": true, "image": false, "rag": true, "image_search": true, "model3d": true, "sound": true}`）。プロジェクトの作成・変更（`20_api_auth_user_project.md` の「5.」）の `features` でも受け付ける。省略したら今の値のまま（作成では `false`）
- 操作ログ（`admin.project.create`・`admin.project.update`）の `features` にも入る

## 4. 生成の作業者

画像生成の作業者（`23_api_image.md` の「5.」）と同じ流れの、別の作業者を 1 つ足す（`sound_worker`）。

1. 起動したときに、`running` の生成を `error`（「生成が中断されました」）にする
2. `queued` の生成を ID の古い順に 1 件取り出し、`running` にして `started_at` を入れる（行をロックして取り出す）
3. ComfyUI の一覧（`/models/checkpoints`・`/models/text_encoders`）で、`SOUND_MODEL`・`SOUND_TEXT_ENCODER` のファイルがあるかを確かめる
4. ワークフロー（下記）を組み立てて `POST /prompt` に送り、`prompt_id` を保存する
5. `GET /history/{prompt_id}` を 1 秒ごとに確かめる。結果が返ったら、`PreviewAudio` のノードの出力の音を `GET /view` で取り出す
6. 生成の行をロックし、まだ `running` のままなら、音と大きさを保存し、`completed` にして `finished_at` を入れる。取り消されていたら保存しない
7. ComfyUI の履歴から消す
8. 失敗したら `error` にし、`error_message` に理由を入れて、`finished_at` を入れる
9. 次の生成へ進む。なければ 2 秒待ってから確かめ直す

| 失敗の理由 | `error_message` |
|---|---|
| ComfyUI に接続できない・タイムアウト | ComfyUI に接続できません |
| モデルのファイルが ComfyUI にない | 効果音のモデル「○○」が ComfyUI にありません（`SOUND_MODEL` か `SOUND_TEXT_ENCODER` のファイル名） |
| 生成を始めてから 30 分たっても終わらない | 時間内に生成が終わりませんでした（ComfyUI に取り消しを送る） |
| そのほか（`/prompt` が 400、ComfyUI の実行のエラー、音がない、想定しない応答・例外） | 効果音を生成できませんでした（想定しない例外はログに出す） |

- 画像生成の「実装で決めた点」（`23_api_image.md` の「6.」の後ろ。`client_id`、失敗の分け方、成功の判定、取り消しとの行き違い、結果を受け取る前の失敗の後片付け、30 分の数え方、DB のエラー）も同じにする
- 画像生成の作業者とは別に動くため、ComfyUI には画像と効果音の生成が 1 件ずつ同時に送られることがある。ComfyUI は受け取った順に 1 件ずつ実行するので、片方はもう片方が終わるまで ComfyUI の中で待つ（30 分の上限には、この待ちも含まれる）
- 環境変数 `SOUND_WORKER_ENABLED`（既定 `true`）が `false` なら作業者を始めない。テストでは `false` にする

### ワークフロー

| ノード | 入力 |
|---|---|
| `CheckpointLoaderSimple` | `ckpt_name`：`SOUND_MODEL` |
| `CLIPLoader` | `clip_name`：`SOUND_TEXT_ENCODER`、`type`：`stable_audio`、`device`：`default` |
| `CLIPTextEncode`（2 つ） | 説明、除きたい音（どちらも `CLIPLoader` の出力を使う） |
| `ConditioningStableAudio` | 2 つの `CLIPTextEncode` の出力に、`seconds_start`：0、`seconds_total`：長さ を付ける（モデルに作る音の長さを伝える） |
| `EmptyLatentAudio` | `seconds`：長さ（1 秒より短いときは 1 秒。ノードの下限が 1.0 秒のため）、`batch_size`：1 |
| `KSampler` | `positive`・`negative`：`ConditioningStableAudio` の出力、`seed`、`steps`、`cfg`：5.0、`sampler_name`：`dpmpp_3m_sde`、`scheduler`：`exponential`、`denoise`：1.0 |
| `VAEDecodeAudio` | `vae`：`CheckpointLoaderSimple` の出力 |
| `TrimAudioDuration` | `start_index`：0、`duration`：長さ（先頭から長さの分だけ残す。1 秒より短い音は、1 秒で作ってから切る） |
| `PreviewAudio` | `TrimAudioDuration` の出力を、一時フォルダ（`type` が `temp`）に FLAC を出す |

- サンプラー・スケジューラー・CFG は固定する（ComfyUI の手本のワークフローの値。手本の `dpmpp_3m_sde_gpu` は、CPU でも同じ結果になる `dpmpp_3m_sde` にする）。画面では変えられない
- 組み立ては、DB・ComfyUI に依存しない関数にし（`app/services/sound_workflow.py`）、単体でテストする

## 5. 効果音の生成

すべて `/api/projects/{project_id}/` の下に置く。

### 共通の確認（この順で行う）

| 順 | 確認 | 違うとき |
|---|---|---|
| 1 | ログインしている | 401 |
| 2 | プロジェクトのメンバーで、アーカイブされていない（管理者も同じ） | 404（「プロジェクトが見つかりません」） |
| 3 | プロジェクトで効果音が有効 | 403（「この機能はこのプロジェクトでは使えません」）。無効にしたあとは、過去の生成も見られない |
| 4 | 生成がこのプロジェクトの自分の生成で、削除されていない（パスに生成の ID があるとき） | 404（「生成が見つかりません」）。ほかのユーザーの生成も 404 |

- 生成の ID が 1〜bigint の最大値の外なら 422

### 生成の情報

```json
{
  "id": 12,
  "status": "completed",
  "queue_position": null,
  "prompt": "three knocks on a wooden door",
  "negative_prompt": "",
  "seconds": 0.5,
  "steps": 25,
  "seed": 42,
  "audio_size": 187000,
  "error_message": null,
  "created_at": "2026-12-05T10:00:00Z",
  "started_at": "2026-12-05T10:00:02Z",
  "finished_at": "2026-12-05T10:01:20Z"
}
```

| 項目 | 内容 |
|---|---|
| `status`・`queue_position`・`error_message`・`started_at`・`finished_at` | 画像生成と同じ（`23_api_image.md` の「6.」）。`queue_position` は効果音の生成だけを数える（画像生成の待ちは数えない） |
| `seed` | 作るときに省略したら、backend が決めた値 |
| `audio_size` | `completed` のときだけ、音（FLAC）の大きさ（バイト）。ほかの状態では `null`。音は「音の取得」の API で取り出す |

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/sound-generations` | 自分の生成の一覧（新しい順。`id` の大きい順） |
| POST | `/sound-generations` | 生成を作る（待ちに入れる）。201。生成の情報を返す |
| GET | `/sound-generations/{generation_id}` | 生成の情報 |
| POST | `/sound-generations/{generation_id}/cancel` | 生成を取り消す（本文は `{}`）。200。生成の情報を返す |
| DELETE | `/sound-generations/{generation_id}` | 生成を削除する。204 |
| GET | `/sound-generations/{generation_id}/audio` | 音の取得（FLAC） |

- 一覧はページ分けをしない。音の中身は含めない

### 作成：`POST /sound-generations`

```json
{
  "prompt": "three knocks on a wooden door",
  "negative_prompt": "",
  "seconds": 0.5,
  "steps": 25,
  "seed": null
}
```

| 項目 | 決まり（違えば 422） |
|---|---|
| `prompt` | 1〜500 文字。空白だけは 422。NUL 文字は 422。言語は確かめない |
| `negative_prompt` | 0〜500 文字。省略したら空。NUL 文字は 422 |
| `seconds` | 0.1〜10.0 の数で、小数第 1 位まで（0.1 の倍数。`0.25` などは 422。浮動小数の誤差（10 倍して整数との差が 0.000001 以内）は、小数第 1 位に丸めて受け付ける）。整数（`3`）も受け付ける。応答は数（`3.0`・`0.5`） |
| `steps` | 10〜50 の整数。省略したら 25 |
| `seed` | 0〜4294967295 の整数か `null`。`null`・省略なら backend が乱数で決める |

- 自分の `queued`・`running` の効果音の生成が、すべてのプロジェクトを通して 3 件あるときは 409（「生成の待ちは 3 件までです。終わるまで待ってください」）。画像生成の 3 件とは別に数える
- 3 件の上限は、画像生成と同じく、ユーザーの行をロックしてから数える
- 確認の順番：共通の確認 → 422 → 409
- 201 で、`queued` の生成の情報を返す

### 取り消し・削除

画像生成と同じ（`23_api_image.md` の「6.」の取り消し・削除）。

- 取り消し：`queued` なら `canceled`。`running` なら `canceled` にして、ComfyUI に取り消しを送る（接続できなくても成功）。ほかの状態は 409（「待ち・生成中の生成だけ取り消せます」）
- 削除：`deleted_at` を入れるだけで、行と音は残す。`queued`・`running` は 409（「生成中は削除できません。取り消してから削除してください」）

### 音の取得：`GET /sound-generations/{generation_id}/audio`

- 共通の確認の 1〜4 のあと、生成が `completed` であることを確かめる。違えば 404（「音が見つかりません」）
- 200。`Content-Type: audio/flac`、本文は FLAC のバイト列
- `Cache-Control` は生成画像と同じ（`IMMUTABLE_FILE_CACHE_CONTROL`。`26_api_model3d.md` の「8.」）
- ダウンロードは、画面が `<a download>` で行う（ファイル名は画面が付ける。`19_screen_sound.md`）。API は `Content-Disposition` を付けない

## 6. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| 効果音が無効なプロジェクト | 403 | この機能はこのプロジェクトでは使えません |
| 生成がない（ほかのユーザーの生成・削除した生成も） | 404 | 生成が見つかりません |
| 音がない（完了していない生成） | 404 | 音が見つかりません |
| 待ち・生成中の生成が 3 件ある | 409 | 生成の待ちは 3 件までです。終わるまで待ってください |
| 待ち・生成中でない生成を取り消そうとした | 409 | 待ち・生成中の生成だけ取り消せます |
| 待ち・生成中の生成を削除しようとした | 409 | 生成中は削除できません。取り消してから削除してください |

## 7. 操作ログ（追加）

`24_api_usage_audit.md` の「4.」の表に足す。

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `sound.generation.create` | 効果音の生成の作成 | 対象 | sound_generation | `{"seconds", "steps"}` |
| `sound.generation.cancel` | 効果音の生成の取り消し | 対象 | sound_generation | `{}` |
| `sound.generation.delete` | 効果音の生成の削除 | 対象 | sound_generation | `{}` |

- 説明（プロンプト）は入れない（画像生成と同じ。本人だけが見られるデータのため）
- `target_type` に `sound_generation` を足す（`34_data_usage_audit.md`）。操作ログの画面（`15_screen_usage_audit.md`）の操作の名前・対象の表示・操作の種類の絞り込み（「効果音」（`sound.`））にも足す
- 音の取得は記録しない。作業者の処理も記録しない

## 8. レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/projects/{id}` | ー | `ProjectResponse`（`features` に `sound` を追加） |
| `GET .../sound-generations` | ー | `list[SoundGeneration]` |
| `POST .../sound-generations` | `SoundGenerationCreateRequest` | `SoundGeneration` |
| `GET .../sound-generations/{id}` | ー | `SoundGeneration` |
| `POST .../sound-generations/{id}/cancel` | `SoundGenerationCancelRequest`（項目なし） | `SoundGeneration` |
| `GET .../sound-generations/{id}/audio` | ー | `audio/flac`（OpenAPI には `responses` の 200 に書く） |

- `status` は文字列の列挙（`Literal`）。画像生成の型と同じ値

## 9. 実装の置き場所とテスト

- ComfyUI の呼び出しは、今の `app/services/comfyui.py` の `ComfyUIClient` に足す（文章の読み取りのモデルの一覧、`PreviewAudio` の音の取り出し）
- 作業者は `app/services/sound_worker.py`、ワークフローは `app/services/sound_workflow.py`、生成の保存・一覧は `app/services/sound_generations.py`、API は `app/api/routes/sound.py`
- 画像生成の作業者と同じ処理（ComfyUI に送って結果を待つ、取り消し・後片付け）は、作るときに共通にできるかを見る。無理に共通にしない（画像生成の動きを変えないことを優先する）
  - 実装で決めた点（`feature/10-sound-api`）：共通にした。取り出し・ComfyUI に送って待つ・取り消し・失敗の保存・ループは `app/services/comfyui_jobs.py` に置き、作業者ごとに違う部分（テーブル、ワークフロー、ファイルの確認、出力の取り出しと保存、失敗の文）を渡す。画像生成の作業者（`image_worker.py`）の関数の名前と動きは変えず、今のテストがそのまま通ることで確かめた。取り消しの API が使う `cancel_in_comfyui` も `comfyui_jobs.py` に移した。作業者のログは `app.services.comfyui_jobs` のロガーから出る（文は前と同じ）。`refactor/11` で、ComfyUI に依存しない部分（取り出し・完了と失敗の保存・中断・ループ）を `app/services/generation_jobs.py` に分けた（ループ・中断の件数のログは `app.services.generation_jobs` のロガーから出る。文は同じ）
  - 画像生成モデルの一覧から効果音のモデルを除く処理は、`app/api/comfyui.py` の `list_image_checkpoints`（管理画面の一覧と、プロジェクトの許可の確認で使う）
- テストでは `ComfyUIClient` を偽物に差し替える（画像生成の偽物に、音を返す・文章の読み取りのモデルの一覧を足す）
- 本物の ComfyUI は自動のテストでは呼ばない。作業の「④ 検証」で、画面から 3 秒の効果音を作って再生・ダウンロードできること、生成中の取り消しを確かめる

確かめること：

- 共通の確認（401・非メンバーの 404・効果音が無効の 403・ほかのユーザーの生成の 404・削除した生成の 404）、入力の 422、3 件の 409（画像生成の待ちとは別に数える）、シードと `steps` の省略、`queue_position` の数え方、一覧の並び
- 取り消し・削除（画像生成と同じ）、完了していない生成の音の 404、音が FLAC で返ること
- 画像生成モデルの一覧に `SOUND_MODEL` が出ないこと、許可できないこと
- 作業者：ワークフローの組み立て、`completed` と音の保存、ファイルがないときの `error` と理由、ComfyUI のエラー・時間切れの `error`、途中で取り消された生成の音を保存しないこと、起動時に `running` を `error` にすること
