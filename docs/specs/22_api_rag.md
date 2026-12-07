# 22. API：ナレッジ・文書の登録・RAG チャット

> ステータス：たたき台（2026-11-19 作成）

フェーズ4で作る API の仕様。テーブルの定義は `32_data_rag.md`、画面は `13_screen_rag.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に、Ollama との接続とチャットの送信は `21_api_llm_chat.md` に従う。

## 1. 決定事項（`feature/4-rag-spec`、2026-11-19）

| 項目 | 決定 | 理由 |
|---|---|---|
| 文書登録の権限（`40_auth_permission.md` の Q1） | 管理者だけ。ナレッジの作成・文書の登録・削除・プロジェクトへの割り当ては、管理者の API（`/api/admin/...`）で行う | 権限の確認を単純にするため。ナレッジは複数のプロジェクトで共有されるので、一般ユーザーが登録すると、ほかのプロジェクトにも見えてしまう |
| 登録できる文書の形式 | テキスト（`.txt`）と Markdown（`.md`）。UTF-8 だけ。PDF・Word は扱わない | ライブラリを増やさないため。必要になったら追加する |
| ファイルの送り方 | 画面でファイルをテキストとして読み、`{name, content}` を JSON で送る。`multipart/form-data` は使わない | テキストだけなら JSON で十分で、CSRF 対策（JSON 以外は 415）に例外を作らずに済むため。python-multipart も不要（`20_api_auth_user_project.md` の「6.」） |
| 埋め込みの実行 | 裏で順に実行する。登録の API は文書を保存してすぐ返し、backend の中の1つの作業者が、待っている文書を古い順に1件ずつ埋め込む（「4.」） | CPU では 2件で約1.6秒かかり、大きな文書では数分かかるため、リクエストの中では待てない |
| RAG チャットの画面 | チャットとは別の画面（`/projects/{id}/rag`）。会話を作るときにナレッジを1つ選び、その会話では変えない | プロジェクトの「RAG」の機能（`rag_enabled`）と、サイドバーの「RAG」のメニューに合わせるため |
| 回答の根拠 | 表示する。検索したチャンク（文書名と文字列）を応答に紐づけて保存し、履歴でも見られるようにする | RAG が動いているか（どの文書を使ったか）を確かめられるようにするため |
| ベクトルの保存・検索 | pgvector の `vector(768)` の列。索引は作らず、コサイン距離（`<=>`）の近い順に4件 | `32_data_rag.md` の document_chunks を参照 |

## 2. 文書の分け方と埋め込み

| 項目 | 内容 |
|---|---|
| 埋め込みのモデル | 環境変数 `EMBEDDING_MODEL`（既定 `granite-embedding:278m`）。768 次元 |
| Ollama の API | `POST /api/embed`（`{"model": ..., "input": [文字列, ...]}`）。返ってくる `embeddings` を使う。接続・読み込みのタイムアウトは、チャットと同じ（`21_api_llm_chat.md` の「2.」） |
| 一度に送る件数 | 文書の埋め込みは 8 チャンクずつ送る |
| チャンクの大きさ | 400 文字ずつに区切り、前のチャンクと 80 文字を重ねる（次のチャンクは 320 文字先から始める） |
| 区切る前の処理 | 改行を LF にそろえる（登録の時に行う）。空白・改行だけのチャンクは作らない |

- 文字数は Python の `len()`（Unicode のコードポイントの数）で数える
- `granite-embedding:278m` が一度に読めるのは 512 トークンまで。日本語の 400 文字はこれに収まる見込み。超えたときは Ollama が後ろを切り捨てる（`/api/embed` の既定の動き）ので、エラーにはしない
- 返ってきた埋め込みの値は、有限の数で float32 に入ること、すべて 0 でないことを確かめ、違えば想定しない応答にする（`08_backend_additions.md` の「10.」。フェーズ14）
- 区切る位置は文字数だけで決める（文や段落の切れ目は見ない）。検索の質が足りなければ後で見直す

## 3. ナレッジの管理（管理者）

ナレッジの情報：

```json
{
  "id": 1,
  "name": "社内規程",
  "description": "就業規則・経費精算のルール",
  "is_archived": false,
  "document_count": 3,
  "project_count": 2,
  "created_at": "2026-11-19T10:00:00Z",
  "updated_at": "2026-11-19T10:00:00Z"
}
```

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/admin/knowledge-bases` | ナレッジの一覧（アーカイブしたものも含む。ID の順） |
| POST | `/api/admin/knowledge-bases` | ナレッジの作成 |
| GET | `/api/admin/knowledge-bases/{knowledge_base_id}` | ナレッジの情報 |
| PATCH | `/api/admin/knowledge-bases/{knowledge_base_id}` | ナレッジの変更（名称、説明、アーカイブ） |
| GET | `/api/admin/knowledge-bases/{knowledge_base_id}/documents` | 文書の一覧（登録した順） |
| POST | `/api/admin/knowledge-bases/{knowledge_base_id}/documents` | 文書の登録 |
| DELETE | `/api/admin/knowledge-bases/{knowledge_base_id}/documents/{document_id}` | 文書の削除 |
| POST | `/api/admin/knowledge-bases/{knowledge_base_id}/documents/{document_id}/retry` | エラーになった文書の埋め込みをやり直す |
| GET | `/api/admin/projects/{project_id}/knowledge-bases` | プロジェクトに割り当てたナレッジの一覧 |
| PUT | `/api/admin/projects/{project_id}/knowledge-bases` | プロジェクトに割り当てるナレッジをまとめて設定する |

- 作成・変更の決まりは、プロジェクトと同じ（`20_api_auth_user_project.md` の「5.」）
  - `name`：1〜100文字。すでに使われていれば 409（「このナレッジ名はすでに使われています」。アーカイブしたものも含む）
  - `description`：0〜1000文字。省略したら空
  - PATCH は送った項目だけを変える。`null` は 422。NUL 文字は 422。前後の空白は取り除かない
  - `updated_at` は、PATCH で項目を1つ以上送ったときだけ更新する（文書の登録・削除では変えない）
- `document_count`：文書の数（状態を問わない）。`project_count`：割り当てているプロジェクトの数（アーカイブしたプロジェクトも含む）
- アーカイブしたナレッジは、RAG チャットで使えなくなる（「5.」）。文書の登録・削除・やり直しは、アーカイブしていてもできる
- ナレッジがなければ 404（「ナレッジが見つかりません」）

### 文書の情報

```json
{
  "id": 5,
  "name": "就業規則.md",
  "char_count": 12034,
  "chunk_count": 38,
  "status": "ready",
  "error_message": null,
  "created_at": "2026-11-19T10:00:00Z",
  "updated_at": "2026-11-19T10:01:10Z"
}
```

- 本文（`content`）は一覧に含めない（大きいため）。本文を見る API は作らない
- `chunk_count` は `ready` になるまで 0

### 文書の登録：`POST .../documents`

```json
{ "name": "就業規則.md", "content": "# 就業規則\n\n第1条 …" }
```

- 201。登録した文書の情報（`status` は `pending`）を返す。埋め込みは裏で行う（「4.」）
- `name`：1〜200文字。末尾が `.txt` か `.md`（大文字・小文字は区別しない）でなければ 400（「登録できるのは .txt と .md のファイルだけです」）。`/`・`\`・NUL 文字は 422
- `content`：1〜300,000 文字。空白・改行だけは 422。NUL 文字は 422。保存の前に改行（CRLF・CR）を LF にそろえる
- 同じナレッジに同じ名前の文書があれば 409（「同じ名前の文書がすでにあります」）。登録し直すときは、先に削除する
- 文字コードの確認（UTF-8 か）は画面で行う（JSON の文字列になった時点で、元の文字コードは分からないため）

### 文書の削除：`DELETE .../documents/{document_id}`

- 204。文書とチャンクを削除する。埋め込みの途中でも削除できる（作業者は、保存の前に文書が残っているかを確かめる）
- 過去の RAG の応答の根拠（`message_sources`）は残る（文書名と文字列を写してあるため）
- 文書がない、またはパスのナレッジの文書でなければ 404（「文書が見つかりません」）

### やり直し：`POST .../documents/{document_id}/retry`

- 本文は `{}`。`status` が `error` の文書を `pending` に戻し、`error_message` を空にする。200。文書の情報を返す
- `error` 以外の文書なら 409（「エラーになった文書だけやり直せます」）

### プロジェクトへの割り当て

`GET /api/admin/projects/{project_id}/knowledge-bases`：

```json
[{ "id": 1, "name": "社内規程", "is_archived": false, "created_at": "2026-11-19T10:00:00Z" }]
```

- 割り当てているナレッジ（アーカイブしたものも含む）を名前の順に返す。`created_at` は割り当てた日時

`PUT /api/admin/projects/{project_id}/knowledge-bases`：

```json
{ "knowledge_base_ids": [1, 3] }
```

- 送った一覧で、割り当てをまとめて置き換える。空の配列なら、すべて外す。200。設定後の一覧（上の GET と同じ形）を返す
- `knowledge_base_ids`：0〜50件。各 ID は 1〜bigint の最大値（外なら 422）。重なっていたら1つにまとめる
- 存在しない ID があれば 400（「存在しないナレッジがあります：3、5」）
- 新しく割り当てるナレッジがアーカイブ済みなら 400（「アーカイブしたナレッジは割り当てられません：○○」）。今の割り当てを残すだけなら、アーカイブ済みでもよい
- 割り当てを外しても、そのナレッジで作った会話・メッセージは残る
- プロジェクトがなければ 404。アーカイブしたプロジェクトでも使える。プロジェクトの `updated_at` は変えない
- 同時の設定に備えて、LLM の許可と同じく、プロジェクトの行をロックしてから置き換える（`21_api_llm_chat.md` の「3.」の実装で決めた点）

## 4. 埋め込みの作業者

backend の起動時（lifespan）に、裏で動く作業（asyncio のタスク）を1つ始め、終了時に止める。

1. 起動したときに、`processing` の文書を `pending` に戻す（前回、途中で止まった文書をやり直すため）
2. `pending` の文書を ID の古い順に1件取り出し、`processing` にする（行をロックして取り出す）
3. 本文をチャンクに分け（「2.」）、8 チャンクずつ Ollama で埋め込む
4. すべて終わったら、文書が残っていて `processing` のままかを確かめ（行をロックする）、チャンクをまとめて保存し、`ready`・`chunk_count`・`embedding_model` を入れる。文書が削除されていたら、何も保存しない
5. 失敗したら `error` にし、`error_message` に理由を入れる。作ったチャンクは保存しない
6. 次の文書へ進む。`pending` の文書がなければ 3 秒待ってから確かめ直す

| 失敗の理由 | `error_message` |
|---|---|
| Ollama に接続できない・タイムアウト | Ollama に接続できません |
| 埋め込みのモデルが Ollama にない（Ollama が 404） | 埋め込みモデル「○○」が Ollama にありません |
| そのほか（想定しない応答・次元の違い・例外） | 埋め込みを作れませんでした（想定しない例外はログに出す） |

- 作業者は1つだけなので、文書は1件ずつ処理される。Ollama は `OLLAMA_NUM_PARALLEL=1` で、チャットの応答と埋め込みも順に処理する（`01_architecture.md` の「5.」）
- Ollama を待つ間は、DB のトランザクションを終えておく（`08_backend_additions.md` の「2.」と同じ）
- 環境変数 `EMBEDDING_WORKER_ENABLED`（既定 `true`）が `false` なら作業者を始めない。テストでは `false` にし、1件を処理する関数（「8.」）を直接呼んで確かめる

## 5. プロジェクトの利用（変更）

### `GET /api/projects/{project_id}` に `knowledge_bases` を追加

```json
{
  "id": 1,
  "name": "サンプルプロジェクト",
  "description": "説明",
  "features": { "chat": true, "image": false, "rag": true },
  "llm_models": ["gemma3:270m", "qwen2.5:0.5b"],
  "knowledge_bases": [{ "id": 1, "name": "社内規程", "description": "就業規則・経費精算のルール" }]
}
```

- `knowledge_bases`：プロジェクトに割り当てた、アーカイブしていないナレッジ（名前の順）。RAG が無効なプロジェクトでも返す
- RAG チャットでも、LLM は `llm_models`（プロジェクトで許可した LLM）から選ぶ。チャットが無効で RAG だけが有効なプロジェクトでも、`llm_models` は RAG で使える

## 6. RAG の会話

すべて `/api/projects/{project_id}/rag/conversations` の下に置く。作り・決まりはチャットの会話（`21_api_llm_chat.md` の「5.」「8.」）と同じで、違うところだけを書く。

### 共通の確認

チャットの「共通の確認」と同じ。ただし、3番目は「プロジェクトで RAG が有効」（違えば 403「この機能はこのプロジェクトでは使えません」）、4番目は「RAG の会話」（`kind` が `rag`。チャットの会話の ID なら 404「会話が見つかりません」）。

- 逆に、チャットの API（`.../conversations`）は `kind` が `chat` の会話だけを扱う（一覧に RAG の会話を出さない。RAG の会話の ID は 404）

### RAG の会話の情報

チャットの会話の情報に `knowledge_base` を加える。

```json
{
  "id": 20,
  "title": "経費精算の締め日",
  "knowledge_base": { "id": 1, "name": "社内規程" },
  "created_at": "2026-11-19T10:00:00Z",
  "updated_at": "2026-11-19T10:05:00Z"
}
```

- `knowledge_base` は、あとで割り当てを外したり、アーカイブしたりしても返す（名前は今の名前）

### RAG のメッセージの情報

チャットのメッセージの情報に `sources`（根拠）を加える。ユーザーのメッセージと、根拠がない応答（検索の前にエラーになったなど）は空の配列。

```json
{
  "id": 201,
  "role": "assistant",
  "content": "経費精算の締め日は毎月25日です。",
  "model": "qwen2.5:0.5b",
  "status": "completed",
  "created_at": "2026-11-19T10:05:00Z",
  "sources": [
    { "rank": 1, "document_id": 5, "document_name": "経費精算.md", "chunk_index": 2, "content": "…締め日は毎月25日とする…" }
  ]
}
```

- `document_id`：文書を削除したあとは `null`

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/rag/conversations` | 自分の RAG の会話の一覧（`updated_at` の新しい順） |
| POST | `/rag/conversations` | 会話を作る `{"knowledge_base_id": 1}`。201。会話の情報を返す |
| GET | `/rag/conversations/{conversation_id}` | 会話の情報と、メッセージの一覧（古い順） |
| PATCH | `/rag/conversations/{conversation_id}` | タイトルを変える（チャットと同じ） |
| DELETE | `/rag/conversations/{conversation_id}` | 会話を削除する（チャットと同じ） |
| POST | `/rag/conversations/{conversation_id}/messages` | メッセージを送り、応答をストリーミングで受け取る（下記） |

- 作成：`knowledge_base_id` が、このプロジェクトに割り当てた、アーカイブしていないナレッジでなければ 400（「このナレッジはこのプロジェクトでは使えません」）。ID が 1〜bigint の最大値の外なら 422

### メッセージの送信：`POST /rag/conversations/{conversation_id}/messages`

リクエストはチャットと同じ（`{"content": ..., "model": ...}`）。確認の順番もチャットと同じで、モデルの確認（400）の次に、ナレッジの確認を加える。

- 会話のナレッジが、今もこのプロジェクトに割り当てられていて、アーカイブしていないこと。違えば 400（「このナレッジはこのプロジェクトでは使えません」）。過去の会話は見られるが、続けて送れない

確認に通ったら、ユーザーのメッセージを保存してから、ストリーミングを始める。

1. `start` の行を送る
2. ユーザーのメッセージを Ollama で埋め込み（1件）、会話のナレッジの `ready` の文書のチャンクから、コサイン距離の近い順に 4 件を探す
3. `sources` の行を送る（見つかったチャンク。0件なら空の配列）
4. 下の「LLM に送る内容」で Ollama の `/api/chat` を呼び、`delta` の行を送る
5. 応答と根拠（`message_sources`）を一緒に保存し、`done` の行を送る

レスポンスの行：

```
{"type": "start", "conversation": {RAG の会話の情報}, "user_message": {RAG のメッセージの情報}}
{"type": "sources", "sources": [{根拠}, ...]}
{"type": "delta", "content": "経費精算の"}
…
{"type": "done", "assistant_message": {RAG のメッセージの情報}}
```

- `error` の行・停止（`interrupted`）の扱いはチャットと同じ。根拠を探した後なら、根拠も一緒に保存する
- 質問の埋め込みに失敗したときは、`sources` の行を送らずに `error` の行で終わる（応答は空の `status: "error"`、根拠なし）

| 埋め込みの失敗 | `error` の行の `detail` |
|---|---|
| Ollama に接続できない・タイムアウト | Ollama に接続できません |
| 埋め込みのモデルが Ollama にない | 埋め込みモデル「○○」が Ollama にありません |
| そのほか | 応答を作れませんでした |

### LLM に送る内容

- 先頭に、次のシステムプロンプトを置く（`{参考文書}` は、今回探したチャンクを順位の順に `[1] 文書名\nチャンクの文字列` の形で、空行を挟んでつないだもの。0件なら「（該当する文書はありません）」）

```
あなたは社内文書をもとに回答するアシスタントです。
次の「参考文書」の内容だけを根拠に、日本語で回答してください。
参考文書に答えが書かれていないときは「文書に記載がありません」と答えてください。

参考文書：
{参考文書}
```

- そのあとに、この会話のメッセージを古い順に並べる（チャットと同じく、`status` が `error` の応答は除く）。過去の質問で探した根拠は送らない（今回の質問で探したものだけ）
- 検索に使うのは、今回のユーザーのメッセージだけ（過去のやりとりは検索に使わない）

## 7. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| ナレッジがない | 404 | ナレッジが見つかりません |
| ナレッジ名の重複 | 409 | このナレッジ名はすでに使われています |
| 文書がない（ほかのナレッジの文書も） | 404 | 文書が見つかりません |
| 文書の名前の末尾が `.txt`・`.md` でない | 400 | 登録できるのは .txt と .md のファイルだけです |
| 同じ名前の文書がある | 409 | 同じ名前の文書がすでにあります |
| エラーでない文書をやり直そうとした | 409 | エラーになった文書だけやり直せます |
| 存在しないナレッジを割り当てようとした | 400 | 存在しないナレッジがあります：○○ |
| アーカイブしたナレッジを新しく割り当てようとした | 400 | アーカイブしたナレッジは割り当てられません：○○ |
| ナレッジの割り当てが、同時のほかの設定と重なった | 409 | ほかの変更と重なりました。もう一度保存してください |
| RAG が無効なプロジェクト | 403 | この機能はこのプロジェクトでは使えません |
| RAG の会話で、使えないナレッジを選んだ・使えなくなった | 400 | このナレッジはこのプロジェクトでは使えません |

## 8. 実装の置き場所とテスト

- Ollama の埋め込みは `OllamaClient` に `embed(model, inputs)` を加える
- チャンクの分け方は DB・Ollama に依存しない関数にし（`app/services/chunking.py`）、単体でテストする
- 埋め込みの作業者は `app/services/embedding_worker.py`。「待っている文書を1件処理する」関数と、それを繰り返すループに分け、テストでは前者を偽物の Ollama で呼ぶ。起動時に作業者を始め、終了時に（Ollama の HTTP クライアントを閉じる前に）止めることは、作業者を偽物に差し替えて lifespan を直接呼んで確かめる（`refactor/4` で追加）
- RAG の会話の API は、チャットの会話の処理（タイトルの自動の付け方、作成中の 409、停止の後始末など）を共通にして使う。共通にする形は実装のときに決める
- テストで偽物の Ollama を使うのはチャットと同じ（`21_api_llm_chat.md` の「7.」）。偽物の埋め込みは、文字列から決まったベクトルを返し、検索の順番を確かめられるようにする

確かめること：

- ナレッジの管理：作成・変更・アーカイブ、名前の重複の 409、一般ユーザーの 403、件数（`document_count`・`project_count`）
- 文書：登録（拡張子の 400、重複の 409、空白だけ・NUL の 422、改行のそろえ方）、削除（チャンクも消える、ほかのナレッジの文書の 404）、やり直し（`error` 以外の 409）
- 作業者：チャンクの分け方、`ready` になること、Ollama のエラーで `error` と理由、途中で削除された文書を保存しないこと、起動時に `processing` を `pending` に戻すこと
- 割り当て：置き換え、存在しない ID・アーカイブ済みの 400、今の割り当てなら残せること、`GET /api/projects/{id}` の `knowledge_bases`（アーカイブしたものを除く）
- RAG の会話：共通の確認（RAG が無効の 403、チャットの会話の ID の 404 と、その逆）、作成のナレッジの確認、行の順番（`start`・`sources`・`delta`・`done`）、根拠の保存、LLM に送る内容（システムプロンプトと履歴）、ナレッジが使えなくなったときの 400、埋め込みの失敗の `error`

### レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/admin/knowledge-bases` | ー | `list[AdminKnowledgeBase]` |
| `POST /api/admin/knowledge-bases` | `KnowledgeBaseCreateRequest` | `AdminKnowledgeBase` |
| `GET /api/admin/knowledge-bases/{id}` | ー | `AdminKnowledgeBase` |
| `PATCH /api/admin/knowledge-bases/{id}` | `KnowledgeBaseUpdateRequest` | `AdminKnowledgeBase` |
| `GET .../documents` | ー | `list[KnowledgeDocument]` |
| `POST .../documents` | `KnowledgeDocumentCreateRequest` | `KnowledgeDocument` |
| `POST .../documents/{id}/retry` | `KnowledgeDocumentRetryRequest`（項目なし） | `KnowledgeDocument` |
| `GET /api/admin/projects/{id}/knowledge-bases` | ー | `list[ProjectKnowledgeBase]` |
| `PUT /api/admin/projects/{id}/knowledge-bases` | `ProjectKnowledgeBasesUpdateRequest` | `list[ProjectKnowledgeBase]` |
| `GET /api/projects/{id}` | ー | `ProjectResponse`（`knowledge_bases: list[ProjectKnowledgeBaseSummary]` を追加） |
| `GET .../rag/conversations` | ー | `list[RagConversation]` |
| `POST .../rag/conversations` | `RagConversationCreateRequest` | `RagConversation` |
| `GET .../rag/conversations/{id}` | ー | `RagConversationDetail`（`messages: list[RagMessage]`） |
| `PATCH .../rag/conversations/{id}` | `ConversationUpdateRequest`（チャットと共通） | `RagConversation` |
| `POST .../rag/conversations/{id}/messages` | `ChatMessageCreateRequest`（チャットと共通） | NDJSON（`RagStreamLine`） |

- 根拠の型は `MessageSource`。会話の `knowledge_base`（`{id, name}`）の型は `RagConversationKnowledgeBase`（`feature/4-rag-chat` で決めた）
- ストリーミングの行の型：`RagStreamStart`・`RagStreamSources`・`ChatStreamDelta`（チャットと共通）・`RagStreamDone`・`RagStreamError`。まとめた型は `RagStreamLine`（`type` で見分ける）

## 9. 実装で決めた点（`feature/4-knowledge`、2026-11-19）

- チャンク：最後のチャンクが前のチャンクにすべて含まれるとき（重なりの部分だけになるとき）は作らない（720 文字なら 2 チャンク、401 文字なら 400 文字と 81 文字の 2 チャンク）
- 本文の 300,000 文字は、改行をそろえる前の、送られてきた文字列で数える（画面の確認と同じ文字列で数えるため）。`char_count` は、そろえた後の文字数
- 本文の「空白・改行だけ」は Python の `strip()` で判断する（全角の空白も空白として扱う）。名前には空白だけの確認をしない（空白だけの名前は拡張子の確認で 400 になる）。名前の重複は大文字・小文字を区別する（`a.md` と `a.MD` は別の文書）
- 確認の順番（文書の登録）：422 → ナレッジの 404 → 拡張子の 400 → 名前の重複の 409。文書の API は、ナレッジがなければ「ナレッジが見つかりません」、ナレッジがあって文書がない（ほかのナレッジの文書を含む）なら「文書が見つかりません」
- やり直しのときに文書が同時に削除されていたら 404（「文書が見つかりません」）
- 割り当て（PUT）：プロジェクトの行をロックしたあと、存在・アーカイブの確認もロックの中で行い、新しく割り当てるナレッジの行も `FOR SHARE` でロックする（確認のあとにアーカイブされないように）。Ollama を呼ばないので、LLM の許可のような「確認とロックの間のずれ」は起きず、409 は主キーの違反になったときだけ（通常は起きない）
- 400 のメッセージの並び：存在しない ID は小さい順、アーカイブしたナレッジは名前の順で、「、」でつなぐ
- 作業者
  - `pending` の文書は、ほかの処理がロックしている行を飛ばして（`SKIP LOCKED`）取り出す
  - 768 次元かの確認は、Ollama に送るまとまり（8 チャンク）ごとに行う。`error_message` は 200 文字で切る
  - 作業者を止めたとき（backend の終了）に途中だった文書は `processing` のまま残り、次の起動で `pending` に戻す。戻すときも `updated_at` を更新する
  - 起動時の戻しや DB のエラーで失敗しても、作業者は止まらない（ログに出し、3 秒待って続ける）
  - 埋め込みのあとの保存（`ready` にする）で DB のエラーが起きたら、ログに出して `error`（「埋め込みを作れませんでした」）にする。`error` にもできなければ `pending` に戻す（`processing` のまま残さないため。レビューで追加）
  - `error_message` の3つの文言は `app/services/embedding_worker.py` の定数に置く（`feature/4-rag-chat` の `error` の行でも使う）
- `OllamaClient.embed` の例外は、チャットとは別にする（404 は `OllamaEmbedModelNotFoundError`、そのほかの想定しない応答は `OllamaEmbedError`）
- マイグレーションの downgrade では、拡張 `vector` は消さない
- 本物の Ollama で、文書の登録から `ready`（768 次元のチャンク）まで、削除でチャンクが消えることを確かめた（2026-11-19）

## 10. 実装で決めた点（`feature/4-rag-chat`、2026-11-19）

- 確認の順番（送信）：422 → モデルの 400 → ナレッジの 400 → 作成中の 409 → ユーザーのメッセージの保存。ナレッジが使えないときは、メッセージを保存せず、Ollama も呼ばない。許可しているモデルとナレッジが使えるかは、同じトランザクションの中で読み、ストリーミングを始める前にトランザクションを終える（チャットと同じ）
- 作成中の会話（409 の判定）は、チャットと RAG で1つにまとめて覚える（会話の ID は同じテーブルのため）
- 検索：コサイン距離が同じときは、チャンクの ID の順
- 質問の埋め込みが 768 次元でないとき、埋め込み・検索の最中の想定しない例外（DB のエラーを含む）は、ログに出して「応答を作れませんでした」の `error` の行にする
- 停止：質問の埋め込みの最中に通信が切れたら、空の応答を根拠なしで `interrupted` にして保存する。`sources` の行のあとに切れたら、探した根拠も一緒に保存する
- 検索のあと、応答の保存までに文書が削除されていたら、根拠の `document_id` を空にして保存する（文書を削除したときと同じ扱い）。保存の間は文書の行を `FOR KEY SHARE` でロックし、外部キーの違反を防ぐ
- システムプロンプトは `role: "system"` の1件として、会話の履歴の前に置く
- 共通にした形：送信の流れは基底クラス `StreamReply`（`app/api/conversation_stream.py`）にまとめ、チャットと RAG で違うところ（Ollama の chat を呼ぶ前の処理、Ollama に送る内容、応答の保存、`done`・`error` の行）だけを `ChatReply`（`app/api/chat_stream.py`）・`RagReply`（`app/api/rag_stream.py`）に書く。作成中の 409・会話の 404・登録の解除は `start_reply`、停止の後始末は `ConversationStreamResponse` で共通にする（`refactor/4` で、共通の部分を `chat_stream.py` から `conversation_stream.py` に分け、`ChatStreamResponse` を `ConversationStreamResponse` に改名した。`delta` の行の型は OpenAPI の名前を変えないため `ChatStreamDelta` のまま共通に使う）
- 埋め込みのモデルがないときの文言と、768 次元かの確認は、埋め込みの作業者と共通の `app/services/embedding.py`（`EMBEDDING_MODEL_NOT_FOUND_MESSAGE`・`has_embedding_dimensions`）を使う（`refactor/4` で `embedding_worker.py` から移した）。接続できないときは、チャットと同じ「Ollama に接続できません」
- OpenAPI のタグは `rag`
- マイグレーションの downgrade ではデータを消さない（RAG の会話は、種類の列がなくなってチャットの会話として残る）
- 本物の Ollama で、2つのモデルでの応答、根拠（2件）の保存、途中で通信を切ったときの `interrupted` と根拠の保存、チャットの一覧・API に RAG の会話が出ないことを確かめた（2026-11-19）
