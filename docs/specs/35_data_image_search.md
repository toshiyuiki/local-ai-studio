# 35. データ：画像ライブラリ・画像検索

> ステータス：たたき台（2026-11-25 作成）

フェーズ7で作るテーブルの定義。API は `25_api_image_search.md` を参照。共通のルールは `30_data_auth_user_project.md` の「1.」に従う。ナレッジ（`32_data_rag.md`）と同じ形にそろえる。

## 1. テーブル

### projects に列を追加

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| image_search_enabled | boolean | 必須、既定値 false | 画像検索を使えるか |

- API では、今の3つと合わせて `features` の `image_search` で返す（`25_api_image_search.md` の「5.」）
- 今あるプロジェクトは、すべて無効になる（既定値）

### image_libraries（画像ライブラリ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| name | varchar(100) | 一意、必須 | 名称 |
| description | text | 必須、既定値 空文字 | 説明 |
| is_archived | boolean | 必須、既定値 false | アーカイブしたか |
| created_at | timestamptz | 必須 | |
| updated_at | timestamptz | 必須 | |

- 削除しない。使わなくなったらアーカイブする（ナレッジと同じ）

### library_images（ライブラリの画像）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| library_id | bigint | 必須、image_libraries への外部キー | |
| name | varchar(200) | 必須 | ファイル名（例：`chara_01.png`） |
| content_type | varchar(32) | 必須、`image/jpeg`・`image/png`・`image/webp` のどれか | 元の画像の形式 |
| data | bytea | 必須 | 元の画像（アップロードされたバイト列をそのまま） |
| byte_size | integer | 必須 | 元の画像のバイト数 |
| width | integer | 空を許す | 幅（`ready` になったときに入れる） |
| height | integer | 空を許す | 高さ（同上） |
| thumbnail | bytea | 空を許す | サムネイル（長い辺 256px の WebP。同上） |
| character_embedding | vector(512) | 空を許す | 同じキャラの検索の特徴（CLIP。同上） |
| similar_embedding | vector(768) | 空を許す | 類似画像の検索の特徴（DINOv2。同上） |
| character_model | varchar(200) | 空を許す | `character_embedding` を作ったモデル名（同上） |
| similar_model | varchar(200) | 空を許す | `similar_embedding` を作ったモデル名（同上） |
| status | varchar(16) | 必須、`pending`・`processing`・`ready`・`error` のどれか | 埋め込みの状態（文書と同じ。`32_data_rag.md`） |
| error_message | varchar(200) | 空を許す | `error` のときの理由 |
| created_by | bigint | 必須、users への外部キー | 登録した管理者 |
| created_at | timestamptz | 必須 | 登録した日時 |
| updated_at | timestamptz | 必須 | 状態が変わった日時 |

- 一意：`(library_id, name)`（同じ画像をうっかり2回登録するのを防ぐ。文書と同じ）
- 索引：`(status, id)`（埋め込みを待っている画像を古い順に探すため）、`(library_id, id)`（ライブラリの画像の一覧）
- 確認の制約：`status` が `ready` なら、`width`・`height`・`thumbnail`・2つの埋め込みとモデル名が入っている
- 画像の削除は、行を削除する（検索の対象から確実に外すため。文書と同じ）
- ベクトルの索引（HNSW など）は作らない。検索のたびに、ライブラリの `ready` の画像すべてとの距離を計算する（`32_data_rag.md` の document_chunks と同じ理由。1つのライブラリは 1,000 枚まで：`25_api_image_search.md` の「3.」）
- 1つの画像に特徴を2つ持たせる理由：検索の種類（同じキャラ・類似画像）で向くモデルが違うため（試しの結果。`25_api_image_search.md` の「1.」）。登録は1回で、両方を作る
- モデルを次元の違うものに変えるときは、マイグレーションで列の型を変え、すべての画像をやり直す必要がある（ナレッジと同じ）
- 一覧を取るときは、`data`・`thumbnail`・埋め込みの列を読まない（大きいため。SQLAlchemy の `deferred` などで外す）

### project_image_libraries（プロジェクトで使える画像ライブラリ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| library_id | bigint | 主キー（複合）、image_libraries への外部キー | |
| created_at | timestamptz | 必須 | 割り当てた日時 |

- 割り当てを外すときは、行を削除する（`project_knowledge_bases` と同じ）

### 検索の記録

- 検索に使った画像（問い合わせの画像）と結果は保存しない。検索は、その場で特徴を作って結果を返すだけにする（`25_api_image_search.md` の「1.」）
- 検索したことは操作ログ（`audit_logs`）に残す（`25_api_image_search.md` の「7.」）

## 2. 関係

```
image_libraries 1 ── * library_images
projects * ── * image_libraries   （project_image_libraries でつなぐ）
```

## 3. マイグレーションの分け方

| 作業ブランチ | 内容 |
|---|---|
| `feature/7-image-libraries` | projects への `image_search_enabled` の追加、image_libraries、library_images、project_image_libraries |

## 4. DB の大きさの見込み

- 元の画像は 1 枚 0.1〜10MB（上限は `25_api_image_search.md` の「3.」）。1,000 枚のライブラリで、平均 1MB なら約 1GB
- サムネイル（WebP、長い辺 256px）は 1 枚 10〜30KB ほど。特徴は 2 つで約 5KB
- バックアップ（`07_backup.md`）は DB に含まれるので、画像が増えるとバックアップの時間と大きさも増える
