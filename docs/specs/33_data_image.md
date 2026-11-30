# 33. データ：画像生成モデル・LoRA の許可・画像生成

> ステータス：たたき台（2026-11-20 作成）

フェーズ5で作るテーブルの定義。API は `23_api_image.md` を参照。共通のルールは `30_data_auth_user_project.md` の「1.」に従う。

## 1. テーブル

### project_image_models（プロジェクトで許可する画像生成モデル）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| model_name | varchar(200) | 主キー（複合） | ComfyUI のチェックポイントのファイル名（例：`v1-5-pruned-emaonly-fp16.safetensors`） |
| created_at | timestamptz | 必須 | 許可した日時 |

### project_loras（プロジェクトで許可する LoRA）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| lora_name | varchar(200) | 主キー（複合） | ComfyUI の LoRA のファイル名（例：`lcm-lora-sdv1-5.safetensors`） |
| created_at | timestamptz | 必須 | 許可した日時 |

- どちらも `project_llm_models`（`31_data_llm_chat.md`）と同じ形。モデル・LoRA のテーブルは作らず、ComfyUI のファイル名で直接許可する。一覧は、いつも ComfyUI から取得する
- 許可を外すときは、行を削除する。生成と画像は残る

### image_generations（画像の生成）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| project_id | bigint | 必須、projects への外部キー | |
| user_id | bigint | 必須、users への外部キー | 生成を作ったユーザー（本人だけが見られる） |
| status | varchar(16) | 必須、`queued`・`running`・`completed`・`error`・`canceled` のどれか | 下記 |
| prompt | text | 必須 | プロンプト（1〜1000 文字） |
| negative_prompt | text | 必須、既定値 空文字 | ネガティブプロンプト（0〜1000 文字） |
| model_name | varchar(200) | 必須 | 画像生成モデルのファイル名 |
| loras | jsonb | 必須、既定値 `[]` | 使う LoRA と強さ（`[{"name": "...", "strength": 1.0}]`、選んだ順） |
| width | smallint | 必須 | |
| height | smallint | 必須 | |
| sampler | varchar(16) | 必須、`lcm` か `euler` | |
| steps | smallint | 必須 | |
| cfg | numeric(3,1) | 必須 | |
| seed | bigint | 必須 | 作るときに省略したら、backend が決めた値を入れる |
| batch_size | smallint | 必須 | 枚数 |
| comfyui_prompt_id | varchar(64) | 空を許す | ComfyUI の `prompt_id`（`POST /prompt` に送ったあとに入れる。取り消しに使う） |
| error_message | varchar(200) | 空を許す | `error` のときの理由 |
| created_at | timestamptz | 必須 | 作った日時 |
| started_at | timestamptz | 空を許す | 生成を始めた日時 |
| finished_at | timestamptz | 空を許す | 完了・失敗・取り消しの日時 |
| deleted_at | timestamptz | 空を許す | 削除した日時。空なら削除していない |

- 索引
  - `(project_id, user_id, id)`：自分の生成の一覧を新しい順に取得するため
  - `(status, id)`：待っている生成を古い順に探す・待ちの順番を数えるため（`documents` と同じ）
- LoRA を別のテーブルにせず `jsonb` にする理由：生成のときの設定を記録するだけで、LoRA の名前で検索・集計しないため。強さは小数第2位で丸めて入れる
- 削除しても行は残す（チャットの会話と同じ。`40_auth_permission.md` の Q2・Q5）
- 1人の未完了の生成（`queued`・`running`）を数えるため、`user_id` と `status` で絞り込む。件数が少ないため、索引は足さない

| status | 意味 |
|---|---|
| `queued` | 生成の順番を待っている |
| `running` | 作業者が ComfyUI で生成している |
| `completed` | 完了。`generated_images` に画像がある |
| `error` | 失敗した。`error_message` に理由 |
| `canceled` | ユーザーが取り消した |

### generated_images（生成した画像）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| generation_id | bigint | 必須、image_generations への外部キー | |
| image_index | smallint | 必須 | 生成の中の順番（0 から） |
| data | bytea | 必須 | PNG のバイト列 |
| byte_size | integer | 必須 | `data` の大きさ（バイト） |
| created_at | timestamptz | 必須 | 保存した日時 |

- 一意：`(generation_id, image_index)`
- 画像は DB に保存する（`23_api_image.md` の「1.」）。生成が `completed` になるときに、まとめて保存する。作っている途中の行は作らない
- 削除の日時は持たない。生成（`image_generations`）の `deleted_at` で見えなくする
- 一覧の取得では `data` を読み込まない（SQLAlchemy の `deferred` などで、画像の取得の API のときだけ読む）
- 幅・高さは生成の行の値と同じなので持たない

## 2. 関係

```
projects 1 ── * project_image_models
projects 1 ── * project_loras
projects 1 ── * image_generations * ── 1 users
image_generations 1 ── * generated_images
```

## 3. マイグレーションの分け方

| 作業ブランチ | 作るテーブル |
|---|---|
| `feature/5-image-models` | project_image_models、project_loras |
| `feature/5-image-gen` | image_generations、generated_images |
