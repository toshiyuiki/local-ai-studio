# 34. データ：利用量（トークン数）・操作ログ

> ステータス：たたき台（2026-11-21 作成）

フェーズ6で作る・変えるテーブルの定義。API は `24_api_usage_audit.md`、画面は `15_screen_usage_audit.md` を参照。共通のルールは `30_data_auth_user_project.md` の「1.」に従う。

## 1. テーブル

### messages（列の追加）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| prompt_tokens | integer | 空を許す | 応答を作るときに Ollama が読んだトークン数（最後の行の `prompt_eval_count`） |
| completion_tokens | integer | 空を許す | 応答のトークン数（最後の行の `eval_count`） |

- 値を入れるのは、応答（`role` が `assistant`）で、Ollama の最後の行（`done: true`）を受け取れたときだけ。ユーザーのメッセージ、停止した応答（`interrupted`）、エラーの応答（`error`）は空にする（Ollama が数を返さないため）
- 列を足す前のメッセージは空のまま（過去の分は数えられない）
- チャットと RAG の両方の応答に入れる。RAG の質問の埋め込み・文書の埋め込みのトークン数は数えない（埋め込みのモデルは小さく、利用者の操作と結びつけにくいため）

### audit_logs（操作ログ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| created_at | timestamptz | 必須 | 操作の日時 |
| user_id | bigint | 空を許す、users への外部キー | 操作したユーザー。ログインの失敗で、ログイン ID に当たるユーザーがいないときは空 |
| login_id | varchar(32) | 必須 | 操作したユーザーのログイン ID（その時の値を写す）。ログインの失敗では、入力されたログイン ID（NUL 文字を取り除き、33 文字以上なら先頭の 32 文字） |
| action | varchar(64) | 必須 | 操作の種類（`24_api_usage_audit.md` の「4.」の表） |
| project_id | bigint | 空を許す、projects への外部キー | 操作したプロジェクト（プロジェクトに関わる操作のとき） |
| target_type | varchar(32) | 空を許す | 操作の対象の種類（`user`・`project`・`knowledge_base`・`document`・`conversation`・`image_generation`。フェーズ7で `image_library`・`library_image`、フェーズ9で `model3d_item`、フェーズ10で `sound_generation`、フェーズ11で `voice_generation` を追加） |
| target_id | bigint | 空を許す | 操作の対象の ID |
| detail | jsonb | 必須、既定値 `{}` | 操作の内容（変えた項目と値など。「2.」） |

- 索引
  - `(id)`（主キー）：新しい順の一覧に使う
  - `(user_id, id)`：ユーザーで絞り込むため
  - `(action, id)`：操作の種類で絞り込むため
- 行は変更・削除しない。消す仕組みも作らない（2〜3 人のモックでは大きくならないため。1年で数万行の見込み）
- ユーザーのログイン ID を写して持つのは、あとからログイン ID が変わっても、その時の値が分かるようにするため（今はログイン ID を変える機能はない）

## 2. `detail` に入れないもの

- パスワード・パスワードのハッシュ・セッションの ID
- チャット・RAG のメッセージの本文、画像生成のプロンプト、文書の本文（本人だけが見られるデータのため。`40_auth_permission.md` の「6.」）。どのメッセージ・生成かは `target_id` で分かる
- 名称・説明などの管理者が入力した値は入れてよい（管理の操作の記録のため）

## 3. 関係

```
users    1 ── * audit_logs
projects 1 ── * audit_logs
```

## 4. マイグレーションの分け方

| 作業ブランチ | 作るテーブル・列 |
|---|---|
| `feature/6-audit-log` | audit_logs |
| `feature/6-usage` | messages の prompt_tokens、completion_tokens |
