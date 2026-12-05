# 37. データ：効果音

> ステータス：たたき台（2026-12-05 作成）

フェーズ10で追加するテーブル。API は `27_api_sound.md` を参照。

## 1. テーブル

### projects に列を追加

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| sound_enabled | boolean | 必須、既定値 false | 効果音を使えるか |

- API では、今の 5 つと合わせて `features` の `sound` で返す（`27_api_sound.md` の「3.」）
- 今あるプロジェクトは、すべて無効になる（既定値）

### sound_generations（効果音の生成）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| project_id | bigint | 必須、projects への外部キー | |
| user_id | bigint | 必須、users への外部キー | 生成を作ったユーザー（本人だけが見られる） |
| status | varchar(16) | 必須、`queued`・`running`・`completed`・`error`・`canceled` のどれか | `image_generations` と同じ（`33_data_image.md`） |
| prompt | text | 必須 | 説明（1〜500 文字） |
| negative_prompt | text | 必須、既定値 空文字 | 除きたい音（0〜500 文字） |
| seconds | numeric(3,1) | 必須 | 長さ（0.1〜10.0 秒、0.1 秒刻み。`feature/10-sound-seconds` で smallint から変えた。今の行はそのままの値になる） |
| steps | smallint | 必須 | ステップ数（10〜50） |
| seed | bigint | 必須 | 作るときに省略したら、backend が決めた値を入れる |
| comfyui_prompt_id | varchar(64) | 空を許す | ComfyUI の `prompt_id`（取り消しに使う） |
| audio | bytea | 空を許す | 音（FLAC）。`completed` のときだけ入る |
| audio_size | integer | 空を許す | `audio` の大きさ（バイト）。`completed` のときだけ入る |
| error_message | varchar(200) | 空を許す | `error` のときの理由 |
| created_at | timestamptz | 必須 | 作った日時 |
| started_at | timestamptz | 空を許す | 生成を始めた日時 |
| finished_at | timestamptz | 空を許す | 完了・失敗・取り消しの日時 |
| deleted_at | timestamptz | 空を許す | 削除した日時。空なら削除していない |

- 索引
  - `(project_id, user_id, id)`：自分の生成の一覧を新しい順に取得するため
  - `(status, id)`：待っている生成を古い順に探す・待ちの順番を数えるため
- 一覧・生成の情報の取得では `audio` を読み込まない（SQLAlchemy の `deferred` などで、音の取得の API のときだけ読む）
- 音を別のテーブルにしない理由：1 回の生成で音は 1 つだけのため（画像生成は 1〜4 枚なので `generated_images` に分けた）
- モデルのファイル名は保存しない（1 つに固定のため。`27_api_sound.md` の「1.」）。サンプラー・CFG も固定のため保存しない
- 削除しても行と音は残す（生成画像と同じ。`40_auth_permission.md` の「6.」）

### 操作ログの対象の種類（`audit_logs.target_type`）

- `sound_generation` を足す（`34_data_usage_audit.md` の audit_logs の表を直す）

## 2. 関係

```
projects ──< sound_generations >── users
```

## 3. マイグレーションの分け方

| 作業ブランチ | 内容 |
|---|---|
| `feature/10-sound-api` | projects への `sound_enabled` の追加、sound_generations |

## 4. DB の大きさの見込み

- 試しでは、FLAC は 3〜4 秒で 110〜300KB、10 秒で約 1.3MB だった
- 1 人が 1 日 20 件を作っても、平均 300KB なら 1 か月で約 180MB。利用者 2〜3 人のモックでは問題にならない
- バックアップ（`07_backup.md`）は DB に含まれるので、件数が増えるとバックアップの大きさも増える
