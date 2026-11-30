# 31. データ：LLM の許可・会話・メッセージ

> ステータス：決定（2026-11-14）

フェーズ3で作るテーブルの定義。API は `21_api_llm_chat.md` を参照。共通のルールは `30_data_auth_user_project.md` の「1.」に従う。

## 1. テーブル

### project_llm_models（プロジェクトで許可する LLM）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| model_name | varchar(200) | 主キー（複合） | Ollama のモデル名（例：`qwen2.5:0.5b`） |
| created_at | timestamptz | 必須 | 許可した日時 |

- LLM のテーブルは作らず、Ollama のモデル名で直接許可する。モデルの一覧は、いつも Ollama から取得する（モデルの追加・削除はスクリプトで行い、アプリでは管理しないため）
- 許可を外すときは、行を削除する（メンバーの関係と同じ）。会話・メッセージは残る

### conversations（会話）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| project_id | bigint | 必須、projects への外部キー | |
| user_id | bigint | 必須、users への外部キー | 会話を作ったユーザー（本人だけが見られる） |
| title | varchar(100) | 空を許す | タイトル。最初のメッセージを送るまでは空 |
| created_at | timestamptz | 必須 | |
| updated_at | timestamptz | 必須 | 作成・タイトルの変更・最後のメッセージの保存の日時 |
| deleted_at | timestamptz | 空を許す | 削除した日時。空なら削除していない |

- 索引：`(project_id, user_id, updated_at)`（一覧の取得のため）。フェーズ4で `(project_id, user_id, kind, updated_at)` に置き換えた（`32_data_rag.md`）
- 削除しても行は残す（`40_auth_permission.md` の Q2・Q5 と揃える）

### messages（メッセージ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| conversation_id | bigint | 必須、conversations への外部キー | |
| role | varchar(16) | 必須、`user` か `assistant` | |
| content | text | 必須 | 内容（応答が途中で終わったときは、それまでの文字列。空もある） |
| model | varchar(200) | 必須 | 送信のときに選んだモデル名 |
| status | varchar(16) | 必須、`completed`・`interrupted`・`error` のどれか | |
| created_at | timestamptz | 必須 | ユーザーのメッセージは送信の日時、応答は保存の日時 |

- 索引：`(conversation_id, id)`（会話の中のメッセージを順に取得するため）
- 並び順は `id` の順（`created_at` は同じ値になることがあるため）
- 応答は、作り終わったとき（完了・停止・エラー）に1回だけ保存する。作っている途中の行は作らない（backend が途中で止まっても、途中の行が残らないようにするため）
  - そのため、backend の再起動などで応答の保存の前に止まったときは、ユーザーのメッセージだけが残る。そのまま続けて送ってよい

## 2. 関係

```
projects 1 ── * project_llm_models
projects 1 ── * conversations * ── 1 users
conversations 1 ── * messages
```

## 3. マイグレーションの分け方

| 作業ブランチ | 作るテーブル |
|---|---|
| `feature/3-llm-models` | project_llm_models |
| `feature/3-chat` | conversations、messages |
