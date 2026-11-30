# 32. データ：ナレッジ・文書・RAG の会話

> ステータス：たたき台（2026-11-19 作成）

フェーズ4で作るテーブルの定義。API は `22_api_rag.md` を参照。共通のルールは `30_data_auth_user_project.md` の「1.」に従う。

## 1. テーブル

### knowledge_bases（ナレッジ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| name | varchar(100) | 一意、必須 | 名称 |
| description | text | 必須、既定値 空文字 | 説明 |
| is_archived | boolean | 必須、既定値 false | アーカイブしたか |
| created_at | timestamptz | 必須 | |
| updated_at | timestamptz | 必須 | |

- ナレッジは削除しない。使わなくなったらアーカイブする（プロジェクトと同じ。`40_auth_permission.md` の Q2）

### documents（文書）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| knowledge_base_id | bigint | 必須、knowledge_bases への外部キー | |
| name | varchar(200) | 必須 | ファイル名（例：`就業規則.md`） |
| content | text | 必須 | 文書の本文（改行は LF にそろえる） |
| char_count | integer | 必須 | 本文の文字数 |
| status | varchar(16) | 必須、`pending`・`processing`・`ready`・`error` のどれか | 埋め込みの状態（下記） |
| error_message | varchar(200) | 空を許す | `error` のときの理由 |
| chunk_count | integer | 必須、既定値 0 | 作ったチャンクの数（`ready` になったときに入れる） |
| embedding_model | varchar(200) | 空を許す | 埋め込みに使ったモデル名（`ready` になったときに入れる） |
| created_by | bigint | 必須、users への外部キー | 登録した管理者 |
| created_at | timestamptz | 必須 | 登録した日時 |
| updated_at | timestamptz | 必須 | 状態が変わった日時 |

- 一意：`(knowledge_base_id, name)`（同じナレッジに同じ名前の文書を2つ置かない。うっかり2回登録するのを防ぐため）
- 索引：`(status, id)`（埋め込みを待っている文書を古い順に探すため）
- 元のファイルは保存しない。本文（テキスト）だけを保存する（txt・md だけを扱うため）
- 文書の削除は、行を削除する（チャンクも一緒に消す）。検索の対象から確実に外すため（「3.」）

| status | 意味 |
|---|---|
| `pending` | 埋め込みを待っている（登録した直後・やり直しを押した後） |
| `processing` | 埋め込みを作っている |
| `ready` | 完了。検索の対象になる |
| `error` | 失敗した。`error_message` に理由 |

### document_chunks（文書のチャンク）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| id | bigint | 主キー | |
| document_id | bigint | 必須、documents への外部キー（文書の削除で一緒に削除） | |
| chunk_index | integer | 必須 | 文書の中の順番（0 から） |
| content | text | 必須 | チャンクの文字列 |
| embedding | vector(768) | 必須 | 埋め込み（`granite-embedding:278m` は 768 次元） |

- 一意：`(document_id, chunk_index)`
- ベクトルの索引（HNSW など）は作らない。検索のたびに、ナレッジのすべてのチャンクとの距離を計算する（下記）
  - 理由：モックでデータが少なく、索引がなくても十分に速い。索引を使うと、ナレッジで絞り込んだときに件数が足りなくなることがあり、その対策（pgvector の `iterative_scan`）が必要になるため。データが増えたら見直す
- 埋め込みのモデルを次元の違うものに変えるときは、マイグレーションで列の型を変え、すべての文書をやり直す必要がある

### project_knowledge_bases（プロジェクトで使えるナレッジ）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| project_id | bigint | 主キー（複合）、projects への外部キー | |
| knowledge_base_id | bigint | 主キー（複合）、knowledge_bases への外部キー | |
| created_at | timestamptz | 必須 | 割り当てた日時 |

- 割り当てを外すときは、行を削除する（`project_llm_models` と同じ）。会話・メッセージは残る

### conversations（会話）に列を追加

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| kind | varchar(16) | 必須、既定値 `chat`、`chat` か `rag` | 会話の種類 |
| knowledge_base_id | bigint | 空を許す、knowledge_bases への外部キー | RAG の会話で使うナレッジ（作るときに決め、変えない） |

- 確認の制約：`kind` が `rag` のときだけ `knowledge_base_id` が入る（`chat` なら空、`rag` なら必須）
- 今ある会話は、すべて `chat` になる（既定値）
- 索引：今の `(project_id, user_id, updated_at)` を `(project_id, user_id, kind, updated_at)` に置き換える（種類ごとに一覧を取得するため）
- チャットと RAG で会話のテーブルを分けない理由：タイトル・削除・メッセージの保存などの扱いが同じで、フェーズ3の処理をそのまま使えるため

### message_sources（応答の根拠）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| message_id | bigint | 主キー（複合）、messages への外部キー | RAG の応答のメッセージ |
| rank | smallint | 主キー（複合） | 検索の順位（1 から） |
| document_id | bigint | 空を許す、documents への外部キー（文書の削除で空にする） | |
| document_name | varchar(200) | 必須 | 検索した時点の文書の名前 |
| chunk_index | integer | 必須 | 検索した時点のチャンクの順番 |
| content | text | 必須 | 検索した時点のチャンクの文字列 |

- チャンクへの外部キーは持たず、名前と文字列を写して保存する。文書を削除・登録し直しても、過去の応答の根拠が見られるようにするため
- 応答（`role` が `assistant`）を保存するときに、一緒に保存する。チャットの応答には行がない

## 2. 関係

```
knowledge_bases 1 ── * documents 1 ── * document_chunks
projects * ── * knowledge_bases   （project_knowledge_bases でつなぐ）
knowledge_bases 1 ── * conversations（kind が rag のもの）
messages 1 ── * message_sources * ── 0..1 documents
```

## 3. マイグレーションの分け方

| 作業ブランチ | 内容 |
|---|---|
| `feature/4-knowledge` | knowledge_bases、documents、document_chunks、project_knowledge_bases |
| `feature/4-rag-chat` | conversations への列の追加（kind・knowledge_base_id）と索引の置き換え、message_sources |

- pgvector の拡張（`CREATE EXTENSION IF NOT EXISTS vector`）は、`feature/4-knowledge` のマイグレーションで有効にする（開発用 DB ではフェーズ1で有効にしてあるが、テスト用 DB や作り直した DB でも動くように）
