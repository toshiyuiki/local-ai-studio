# 30. データ：認証・ユーザー・プロジェクト

> ステータス：決定（2026-11-13）

フェーズ2で作るテーブルの定義。API は `20_api_auth_user_project.md` を参照。

## 1. 共通のルール

- テーブル名は英小文字の複数形、列名は英小文字とアンダースコア
- ID は整数の連番（`bigint`、`GENERATED ALWAYS AS IDENTITY`）。セッションだけは例外（下記）
- 日時は `timestamptz`。`created_at` と `updated_at` は、アプリ側で設定する
- テーブルの作成と変更は、Alembic のマイグレーションで行う
- データは削除せず、無効化・アーカイブで扱う（`40_auth_permission.md` の Q2）。例外は、セッションとメンバーの関係

## 2. テーブル

### users（ユーザー）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| login_id | varchar(32) | 一意、必須 | ログイン ID |
| display_name | varchar(50) | 必須 | 表示名 |
| password_hash | varchar(255) | 必須 | Argon2id のハッシュ値 |
| role | varchar(16) | 必須、`admin` か `user` | ロール |
| is_active | boolean | 必須、既定値 true | 無効にするとログインできない |
| created_at | timestamptz | 必須 | |
| updated_at | timestamptz | 必須 | |

### sessions（ログインのセッション）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | char(64) | 主キー | セッションの ID の SHA-256（16進数） |
| user_id | bigint | 必須、users への外部キー | |
| created_at | timestamptz | 必須 | |
| expires_at | timestamptz | 必須 | 有効期限（ログインから7日） |

- ログアウト、ユーザーの無効化、パスワードの変更で、行を削除する
- 期限切れの行は、そのセッションでアクセスがあったときに削除する（定期的な掃除の仕組みは作らない）

### projects（プロジェクト）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| name | varchar(100) | 一意、必須 | 名称 |
| description | text | 必須、既定値 空文字 | 説明 |
| chat_enabled | boolean | 必須、既定値 false | チャットを使えるか |
| image_enabled | boolean | 必須、既定値 false | 画像生成を使えるか |
| rag_enabled | boolean | 必須、既定値 false | RAG を使えるか |
| is_archived | boolean | 必須、既定値 false | アーカイブしたか |
| created_at | timestamptz | 必須 | |
| updated_at | timestamptz | 必須 | |

- API では、3つの `*_enabled` を `features`（`chat`・`image`・`rag`）にまとめて返す

### project_members（プロジェクトのメンバー）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| user_id | bigint | 主キー（複合）、users への外部キー | |
| created_at | timestamptz | 必須 | メンバーに追加した日時 |

- メンバーから外すときは、行を削除する。チャット履歴などは「プロジェクト × ユーザー」で保存するため、メンバーの行を消してもデータは残る

## 3. 関係

```
users 1 ── * sessions
users * ── * projects   （project_members でつなぐ）
```

## 4. マイグレーションの分け方

| 作業ブランチ | 作るテーブル |
|---|---|
| `feature/2-auth` | users、sessions |
| `feature/2-user-project` | projects、project_members |
