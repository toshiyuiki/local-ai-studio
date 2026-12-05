# 38. データ：ボイス

> ステータス：たたき台（2026-12-05 作成）

フェーズ11で追加するテーブル。API は `28_api_voice.md` を参照。

## 1. テーブル

### projects に列を追加

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| voice_enabled | boolean | 必須、既定値 false | ボイスを使えるか |

- API では、今の 6 つと合わせて `features` の `voice` で返す（`28_api_voice.md` の「4.」）
- 今あるプロジェクトは、すべて無効になる（既定値）

### voice_generations（ボイスの生成）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| project_id | bigint | 必須、projects への外部キー | |
| user_id | bigint | 必須、users への外部キー | 生成を作ったユーザー（本人だけが見られる） |
| status | varchar(16) | 必須、`queued`・`running`・`completed`・`error`・`canceled` のどれか | `sound_generations` と同じ（`37_data_sound.md`） |
| text | text | 必須 | 文章（1〜300 文字） |
| voice | varchar(100) | 必須 | 声の名前（`voice` のフォルダの名前） |
| style | varchar(50) | 必須 | スタイルの名前 |
| speed | numeric(2,1) | 必須 | 速さ（0.5〜2.0） |
| style_weight | numeric(3,1) | 必須 | スタイルの強さ（0.0〜10.0） |
| pitch | numeric(2,1) | 必須 | 声の高さ（0.7〜1.3） |
| audio | bytea | 空を許す | 音（FLAC）。`completed` のときだけ入る |
| audio_size | integer | 空を許す | `audio` の大きさ（バイト）。`completed` のときだけ入る |
| audio_seconds | numeric(5,1) | 空を許す | 音の長さ（秒）。`completed` のときだけ入る |
| error_message | varchar(200) | 空を許す | `error` のときの理由 |
| created_at | timestamptz | 必須 | 作った日時 |
| started_at | timestamptz | 空を許す | 生成を始めた日時 |
| finished_at | timestamptz | 空を許す | 完了・失敗・取り消しの日時 |
| deleted_at | timestamptz | 空を許す | 削除した日時。空なら削除していない |

- 索引：`(project_id, user_id, id)`・`(status, id)`（`sound_generations` と同じ理由）
- 一覧・生成の情報の取得では `audio` を読み込まない（`sound_generations` と同じ）
- `comfyui_prompt_id` に当たる列はない（`voice` には途中で止める API がないため。`28_api_voice.md` の「3.」）
- 声の名前は、声のフォルダを消したあとも残る（一覧で何の声で作ったかを出すため。声の一覧への外部キーはない）
- 削除しても行と音は残す（生成画像・効果音と同じ。`40_auth_permission.md` の「6.」）

### 操作ログの対象の種類（`audit_logs.target_type`）

- `voice_generation` を足す（`34_data_usage_audit.md` の audit_logs の表を直す）

## 2. 関係

```
projects ──< voice_generations >── users
```

## 3. マイグレーションの分け方

| 作業ブランチ | 内容 |
|---|---|
| `feature/11-voice-api` | projects への `voice_enabled` の追加、voice_generations |

## 4. DB の大きさの見込み

- 試しの音を FLAC にすると、約 50KB/秒だった（1 秒の音で約 50KB、27 秒で約 1.2MB）。300 文字（約 1 分）で約 3MB
- 1 人が 1 日 20 件（平均 10 秒）を作っても、1 か月で約 300MB。利用者 2〜3 人のモックでは問題にならない
- バックアップ（`07_backup.md`）は DB に含まれるので、件数が増えるとバックアップの大きさも増える
