# 36. データ：3D モデル

> ステータス：たたき台（2026-12-03 作成）

フェーズ9で追加するテーブル。API は `26_api_model3d.md` を参照。

## 1. テーブル

### projects に列を追加

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| model3d_enabled | boolean | 必須、既定値 false | 3D モデルを使えるか |

- API では、今の 4 つと合わせて `features` の `model3d` で返す（`26_api_model3d.md` の「3.」）
- 今あるプロジェクトは、すべて無効になる（既定値）

### model3d_items（3D モデル）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| project_id | bigint | 必須、projects への外部キー | |
| user_id | bigint | 必須、users への外部キー | 作ったユーザー（本人だけが見られる） |
| title | varchar(100) | 必須、既定値 空文字 | 名前（0〜100 文字） |
| script | text | 必須 | 台本（1〜20,000 文字） |
| glb | bytea | 必須 | GLB のバイト列（10MB まで） |
| glb_size | integer | 必須 | `glb` の大きさ（バイト） |
| preview_png | bytea | 必須 | プレビューの PNG（512×512、4 方向） |
| size_x | double precision | 必須 | 外形の寸法（メートル） |
| size_y | double precision | 必須 | 同上 |
| size_z | double precision | 必須 | 同上 |
| vertex_count | integer | 必須 | 頂点の数 |
| face_count | integer | 必須 | 面の数 |
| components | integer | 必須 | つながっていない部品の数 |
| watertight | boolean | 必須 | すき間のない立体か |
| warnings | jsonb | 必須、既定値 `[]` | Forma の注意（文字列の配列。最大 10 件） |
| elapsed_ms | integer | 必須 | Forma の計算の時間（ミリ秒。forma-runner が四捨五入した整数） |
| forma_version | varchar(16) | 必須 | 作ったときの Forma の版（例：`0.4.2`） |
| created_at | timestamptz | 必須 | 作った日時 |
| deleted_at | timestamptz | 空を許す | 削除した日時。空なら削除していない |

- 索引：`(project_id, user_id, id)`（自分の 3D モデルの一覧を新しい順に取得するため）
- 一覧の取得では `script`・`glb`・`preview_png` を読み込まない（SQLAlchemy の `deferred` などで、必要な API のときだけ読む）
- 寸法を 3 つの列にする理由：API で配列（`size`）にまとめて返すだけで、列で検索しないが、`jsonb` より型がはっきりするため
- STL は保存しない（ダウンロードのときに GLB から作る。`26_api_model3d.md` の「1.」）
- 削除しても行は残す（生成画像と同じ。`40_auth_permission.md` の「6.」）
- 作るのに失敗した台本は保存しない（`26_api_model3d.md` の「1.」）

### 操作ログの対象の種類（`audit_logs.target_type`）

- `model3d_item` を足す（`34_data_usage_audit.md` の audit_logs の表を直す）

## 2. 関係

```
projects ──< model3d_items >── users
```

## 3. マイグレーションの分け方

| 作業ブランチ | 内容 |
|---|---|
| `feature/9-model3d-api` | projects への `model3d_enabled` の追加、model3d_items |

## 4. DB の大きさの見込み

- 試しでは、GLB は 1 件 2KB〜1.6MB、プレビューは 10〜60KB だった。上限は GLB 10MB
- 1 人が 1 日 20 件を作っても、平均 200KB なら 1 か月で約 120MB。利用者 2〜3 人のモックでは問題にならない
- バックアップ（`07_backup.md`）は DB に含まれるので、件数が増えるとバックアップの大きさも増える
