# 21. API：LLM の管理・チャット

> ステータス：決定（2026-11-14）

フェーズ3で作る API の仕様。テーブルの定義は `31_data_llm_chat.md`、画面は `12_screen_chat.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に従う。

## 1. 決定事項（`feature/3-chat-spec`、2026-11-14）

| 項目 | 決定 | 理由 |
|---|---|---|
| 応答のストリーミング | する。レスポンスを NDJSON（1行に1つの JSON）で返す（「5.」） | CPU で動かすため応答に時間がかかり、逐次表示の方針（`01_architecture.md` の「5.」）に合わせる。SSE（EventSource）は POST に使えないため、fetch で読める NDJSON にする |
| チャット履歴の共有（`00_overview.md` の Q4） | 共有しない。会話は「プロジェクト × ユーザー」に保存し、本人だけが見られる。管理者も、ほかのユーザーの会話は見られない | `40_auth_permission.md` の「6.」と同じ考え方。共有は必要になったら追加する |
| HTTP クライアント | httpx2 に切り替える（`08_backend_additions.md` の「2.」） | httpx の後継（API 互換）で、Starlette の TestClient も httpx2 を求めているため |
| Ollama の呼び出しのテスト | 偽物に差し替える。本物の Ollama は手動の動作確認だけで使う（「7.」） | 応答が毎回変わり、時間もかかるため、自動のテストでは結果を確かめられない |
| モデルの管理の範囲 | Ollama にあるモデルの一覧と、プロジェクトごとの許可だけ。追加・削除は `scripts/setup-models.ps1` | 2026-11-14 決定 |

## 2. Ollama との接続

| 項目 | 内容 |
|---|---|
| 接続先 | 環境変数 `OLLAMA_BASE_URL`（既定 `http://ollama:11434`） |
| モデルの一覧 | Ollama の `GET /api/tags`。`capabilities` に `completion` を含むモデルだけを LLM として扱う（埋め込み専用の `granite-embedding:278m` などを除く） |
| チャット | Ollama の `POST /api/chat`（`stream: true`）。返ってくる NDJSON を1行ずつ読む |
| タイムアウト | 接続は 5 秒。応答の読み込みは、次のデータまで 300 秒（CPU でモデルを読み込む時間と、ほかの応答の順番待ちを含むため） |
| 同時の実行 | Ollama の `OLLAMA_NUM_PARALLEL=1` で、応答を1件ずつ作る（`01_architecture.md` の「5.」）。backend では順番待ちの仕組みを作らない（Ollama が順に処理する） |

- Ollama に接続できない・タイムアウト・Ollama がエラーを返したときの扱いは、API ごとに下で決める

## 3. LLM の管理（管理者）

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/admin/llm-models` | Ollama にある LLM の一覧 |
| GET | `/api/admin/projects/{project_id}/llm-models` | プロジェクトで許可している LLM の一覧 |
| PUT | `/api/admin/projects/{project_id}/llm-models` | プロジェクトで許可する LLM をまとめて設定する |

### 一覧：`GET /api/admin/llm-models`

```json
[
  {
    "name": "qwen2.5:0.5b",
    "parameter_size": "494.03M",
    "size": 397821319,
    "modified_at": "2026-11-12T14:24:15Z",
    "project_count": 2
  }
]
```

- `name`・`parameter_size`・`size`（バイト）・`modified_at` は Ollama の `/api/tags` の値。`parameter_size` がなければ `null`
- `project_count`：そのモデルを許可しているプロジェクトの数（アーカイブしたものも含む）
- 並び順は名前の順（Python の `sorted` による文字のコードポイントの順。大文字は小文字より先になる）
- Ollama に接続できない・タイムアウト・エラーのときは 503（「Ollama に接続できません」）

### 許可の一覧：`GET /api/admin/projects/{project_id}/llm-models`

```json
[{ "name": "qwen2.5:0.5b", "created_at": "2026-11-14T10:00:00Z" }]
```

- DB に保存した許可だけを返す（Ollama は呼ばない）。並び順は名前の順（DB の照合順序による順。今の DB は `en_US.utf8`。大文字・小文字や記号を含む名前では、上の Ollama の一覧（コードポイントの順）と並びが違うことがある）
- Ollama から消えたモデルも、許可を外すまで残る。画面で、Ollama の一覧（上）と突き合わせて「Ollama にありません」と表示する
- プロジェクトがなければ 404。アーカイブしたプロジェクトでも使える（メンバーの API と同じ）

### 設定：`PUT /api/admin/projects/{project_id}/llm-models`

```json
{ "names": ["qwen2.5:0.5b", "gemma3:270m"] }
```

- 送った一覧で、許可をまとめて置き換える。空の配列なら、すべての許可を外す
- 200。設定後の許可の一覧（上の GET と同じ形）を返す
- 新しく許可するモデル（今は許可していないもの）は、Ollama の LLM の一覧にあるかを確かめる
  - ないときは 400（「Ollama にないモデルは許可できません：○○」。○○ はモデル名を「、」でつなぐ）
  - Ollama に接続できないときは 503（「Ollama に接続できません」）
  - 許可を外すだけ・今の許可を残すだけのときは、Ollama を呼ばない（Ollama から消えたモデルの許可も残せる）
- `names`：0〜50件。各モデル名は 1〜200 文字、NUL 文字は 422。同じ名前が重なっていたら1つにまとめる
- 許可を外しても、そのモデルで作った会話・メッセージは残る
- プロジェクトの `updated_at` は変えない

### 実装で決めた点（`feature/3-llm-models`、2026-11-14）

- Ollama の `/api/tags` で `capabilities` がないモデルは、LLM か分からないため一覧から除く
- Ollama の日時（ナノ秒の9桁）は、マイクロ秒（6桁）までにして返す
- Ollama を呼ぶ API（一覧・設定）は `async` で書き、DB の処理はスレッドで実行する（`08_backend_additions.md` の「2.」）
- 設定（`PUT`）は、同時のリクエストで主キーの違反にならないよう、プロジェクトの行をロックしてから置き換える（`FOR NO KEY UPDATE`。メンバーの追加などの外部キーの確認とぶつからないようにする）
- ロックを取ったあとに読み直した許可から見て、新しく追加することになるモデルが、Ollama で確かめたものに入っていなければ 409（「ほかの変更と重なりました。もう一度保存してください」）。確かめたあとに、ほかの設定で許可が外された場合に、Ollama で確かめないまま許可するのを防ぐため
- Ollama を呼ぶ前に DB のトランザクションを終える（Ollama を待つ間、DB の接続をトランザクションの途中のまま持ち続けないため）
- Ollama の応答が想定しない形（`models` の要素がオブジェクトでないなど）のときも、503 にする
- 今も許可しているモデルは、許可した日時（`created_at`）を変えない

## 4. プロジェクトの利用（変更）

### `GET /api/projects/{project_id}` に `llm_models` を追加

```json
{
  "id": 1,
  "name": "サンプルプロジェクト",
  "description": "説明",
  "features": { "chat": true, "image": false, "rag": false },
  "llm_models": ["gemma3:270m", "qwen2.5:0.5b"]
}
```

- `llm_models`：プロジェクトで許可している LLM の名前（名前の順。許可の一覧と同じく DB の照合順序による順）。DB の許可をそのまま返し、Ollama は呼ばない（プロジェクトの画面を開くたびに Ollama を呼ばないため）
  - Ollama から消えたモデルも含まれる。そのモデルで送信すると、応答の作成でエラーになる（「5.」の `error`）
- チャットが無効なプロジェクトでも返す（画面は機能が無効なら使わない）

## 5. 会話（チャット）

すべて `/api/projects/{project_id}/conversations` の下に置く。

### 共通の確認（この順で行う）

| 順 | 確認 | 違うとき |
|---|---|---|
| 1 | ログインしている | 401 |
| 2 | プロジェクトのメンバーで、アーカイブされていない（管理者も同じ） | 404（「プロジェクトが見つかりません」） |
| 3 | プロジェクトでチャットが有効 | 403（「この機能はこのプロジェクトでは使えません」）。無効にしたあとは、過去の会話も見られない |
| 4 | 会話がこのプロジェクトの自分の会話で、削除されていない（パスに会話の ID があるとき） | 404（「会話が見つかりません」）。ほかのユーザーの会話も 404 |

- 会話の ID が 1〜bigint の最大値の外なら 422（`20_api_auth_user_project.md` の「5.」と同じ）

### 会話の情報

```json
{
  "id": 10,
  "title": "Docker の使い方",
  "created_at": "2026-11-14T10:00:00Z",
  "updated_at": "2026-11-14T10:05:00Z"
}
```

- `title`：最初のメッセージを送ったときに、その内容から自動で付ける（改行・連続する空白を1つの空白にまとめ、前後の空白を除いて、先頭 30 文字。30 文字を超えたら末尾に「…」）。メッセージを送る前は `null`（画面は「新しい会話」と表示する）
- `updated_at`：作成・タイトルの変更・最後のメッセージの保存の日時

### メッセージの情報

```json
{
  "id": 101,
  "role": "assistant",
  "content": "Docker は…",
  "model": "qwen2.5:0.5b",
  "status": "completed",
  "created_at": "2026-11-14T10:05:00Z"
}
```

| 項目 | 内容 |
|---|---|
| `role` | `user`（ユーザーの入力）か `assistant`（LLM の応答） |
| `model` | 送信のときに選んだモデル。ユーザーのメッセージにも同じ値を入れる |
| `status` | `completed`（完了）、`interrupted`（ユーザーが止めた・通信が切れた）、`error`（Ollama のエラー）。ユーザーのメッセージは常に `completed` |

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/conversations` | 自分の会話の一覧（`updated_at` の新しい順） |
| POST | `/conversations` | 会話を作る（本文は `{}`）。201。会話の情報を返す |
| GET | `/conversations/{conversation_id}` | 会話の情報と、メッセージの一覧（古い順） |
| PATCH | `/conversations/{conversation_id}` | タイトルを変える `{"title": "..."}`（1〜100 文字、NUL 文字は 422、前後の空白は除かない）。200 |
| DELETE | `/conversations/{conversation_id}` | 会話を削除する。204 |
| POST | `/conversations/{conversation_id}/messages` | メッセージを送り、応答をストリーミングで受け取る（下記） |

- 削除は、行に削除した日時（`deleted_at`）を入れるだけで、データは残す（`40_auth_permission.md` の Q2・Q5 と揃える）。削除した会話は、どの API からも 404 になり、元に戻す API は作らない
- 一覧はページ分けをしない（`20_api_auth_user_project.md` の「1.」）

### メッセージの送信：`POST /conversations/{conversation_id}/messages`

リクエスト：

```json
{ "content": "Docker の使い方を教えて", "model": "qwen2.5:0.5b" }
```

- `content`：1〜10000 文字。空白だけは 422。NUL 文字は 422
- `model`：プロジェクトで許可している LLM（`llm_models`）のどれか。違えば 400（「このモデルはこのプロジェクトでは使えません」）
- 同じ会話で応答を作っている最中なら 409（「応答を作成中です。終わってから送ってください」）。backend のメモリで、応答を作っている会話を覚えておく（Uvicorn は1プロセスで動かすため）

ここまでの確認に通ったら、ユーザーのメッセージを保存してから、`200`・`Content-Type: application/x-ndjson` でストリーミングを始める。以降のエラーは HTTP ステータスではなく、下の `error` の行で知らせる。

レスポンス（1行に1つの JSON。行の順番）：

```
{"type": "start", "conversation": {会話の情報}, "user_message": {メッセージの情報}}
{"type": "delta", "content": "Docker"}
{"type": "delta", "content": " は"}
…
{"type": "done", "assistant_message": {メッセージの情報}}
```

| 行の種類 | 内容 |
|---|---|
| `start` | 最初に1回。保存したユーザーのメッセージと、タイトルを付けたあとの会話の情報 |
| `delta` | 応答の続きの文字列。Ollama から届くたびに送る（空の文字列は送らない） |
| `done` | 最後に1回。保存した応答のメッセージ（`status` は `completed`） |
| `error` | Ollama のエラーで応答を作れなかったとき、`done` の代わりに最後に1回。`{"type": "error", "detail": "...", "assistant_message": {...}}` |

- `error` のとき、それまでに届いた応答を `status: "error"` で保存し、`assistant_message` に入れる（応答が空でも保存する。画面の履歴に、エラーで終わったことを残すため）
  - Ollama に接続できない・タイムアウト：「Ollama に接続できません」
  - モデルが Ollama にない（Ollama が 404）：「モデル「○○」が Ollama にありません」
  - そのほか：「応答を作れませんでした」
- ユーザーが停止したとき（画面が通信を切ったとき）は、Ollama への要求も止め、それまでの応答を `status: "interrupted"` で保存する（届いた文字がなくても保存する）
- Ollama に送る会話の内容：この会話のメッセージを古い順にすべて送る。ただし `status` が `error` の応答は送らない。システムプロンプトは付けない。Ollama の設定（温度など）は既定のまま
- 会話の `updated_at` は、ユーザーのメッセージを保存したときと、応答を保存したときに更新する

### レスポンス・リクエストの型の名前（Pydantic）

frontend の型（`types.gen.ts`）の名前になるため、並行で作る前に決めておく。

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/admin/llm-models` | ー | `list[AdminLlmModel]` |
| `GET /api/admin/projects/{project_id}/llm-models` | ー | `list[ProjectLlmModel]` |
| `PUT /api/admin/projects/{project_id}/llm-models` | `ProjectLlmModelsUpdateRequest` | `list[ProjectLlmModel]` |
| `GET /api/projects/{project_id}` | ー | `ProjectResponse`（`llm_models: list[str]` を追加） |
| `GET .../conversations` | ー | `list[Conversation]` |
| `POST .../conversations` | `ConversationCreateRequest`（項目なし） | `Conversation` |
| `GET .../conversations/{conversation_id}` | ー | `ConversationDetail`（`messages: list[ChatMessage]`） |
| `PATCH .../conversations/{conversation_id}` | `ConversationUpdateRequest` | `Conversation` |
| `POST .../conversations/{conversation_id}/messages` | `ChatMessageCreateRequest` | NDJSON（下記） |

- NDJSON の各行の型は、4つの行の型をまとめた `ChatStreamLine`（`type` で見分ける。各行の `type` は必須の項目）として、200 の `application/x-ndjson` に載せる（`feature/3-chat` で追加）

- ストリーミングの各行の型（`ChatStreamStart`・`ChatStreamDelta`・`ChatStreamDone`・`ChatStreamError`）も Pydantic で定義し、OpenAPI に載せる（`responses` の 200 に `application/x-ndjson` として書き、frontend の型を作れるようにする）
- メッセージの型は `ChatMessage` にする（`Message` は frontend の UI 部品の名前と紛らわしいため）

## 6. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| Ollama に接続できない（管理者の API） | 503 | Ollama に接続できません |
| Ollama にないモデルを許可しようとした | 400 | Ollama にないモデルは許可できません：○○ |
| チャットが無効なプロジェクト | 403 | この機能はこのプロジェクトでは使えません |
| 会話がない（ほかのユーザーの会話・削除した会話も） | 404 | 会話が見つかりません |
| 許可していないモデルで送信した | 400 | このモデルはこのプロジェクトでは使えません |
| 応答を作成中の会話に送信した | 409 | 応答を作成中です。終わってから送ってください |
| LLM の許可の設定が、同時に来たほかの設定と重なった | 409 | ほかの変更と重なりました。もう一度保存してください |

## 7. テスト

- Ollama の呼び出しは、`app/services/ollama.py` の `OllamaClient` にまとめ、FastAPI の依存関係（`get_ollama_client`）で受け取る
- API のテストでは、`app.dependency_overrides` で `OllamaClient` を偽物に差し替える。偽物は、決めた文字列を少しずつ返す・途中でエラーを出す・接続できない、を選べるようにする
- `OllamaClient` 自体のテストは、httpx2 の `MockTransport` で Ollama の応答（`/api/tags` の JSON、`/api/chat` の NDJSON、404・500、接続の失敗）をまねて確かめる。非同期のテストは anyio の pytest プラグイン（`@pytest.mark.anyio`）を使う（anyio は FastAPI の依存として入っているため、ライブラリを増やさない）
- 本物の Ollama は、自動のテストでは呼ばない。作業の「④ 検証」で、画面から2つのモデル（`qwen2.5:0.5b`・`gemma3:270m`）で応答が返ることを確かめる

確かめること：

- LLM の管理：一覧（埋め込み専用を除く、`project_count`）、Ollama に接続できないときの 503、許可の置き換え、Ollama にないモデルの 400、外すだけなら Ollama を呼ばないこと、一般ユーザーの 403
- プロジェクトの情報：`llm_models` が許可の一覧になること
- 会話：共通の確認（401・非メンバーの 404・チャットが無効の 403・ほかのユーザーの会話の 404・削除した会話の 404）、一覧の並び、タイトルの自動の付け方、タイトルの変更、削除
- 送信：ストリーミングの行の順番と保存される内容、許可していないモデルの 400、作成中の 409、Ollama のエラーで `error` の行と `status: "error"` の保存、通信が切れたときの `interrupted` の保存、Ollama に送る会話の内容（`error` の応答を除く）

## 8. 実装で決めた点（`feature/3-chat`、2026-11-14）

- 確認の順番：共通の確認（401 → 404 → 403 → 会話の 404）は依存関係の中で行うため、本文の 422 はそのあとになる。送信は 422 → 400 → 409 → ユーザーのメッセージの保存の順
- ユーザーのメッセージは、会話の行をロック（`FOR UPDATE`）して、削除されていないかを確かめ直してから保存する。確認のあとに削除されていたら 404
- タイトルを自動で付けるのは、会話の `title` が `null` のときだけ（送る前に名前を変えていれば、そのまま残す）。切った位置が空白なら、空白が残る（「〜 …」）
- 応答の作成中に会話が削除されても、応答は保存し、会話の `updated_at` も更新する（データを残すため）
- Ollama のエラーの分け方（`error` の行の `detail`）
  - 「Ollama に接続できません」：接続の失敗、タイムアウト、通信の途切れ（Ollama が途中で接続を閉じたときも含む。httpx2 の `TransportError`）
  - 「モデル「○○」が Ollama にありません」：Ollama が 404 を返したとき
  - 「応答を作れませんでした」：そのほか（200 以外の応答、途中の `{"error": ...}` の行、JSON でない行、最後の行（`done: true`）がないまま終わった、想定しない例外。想定しない例外はログに出す）
- Ollama に送る内容：`interrupted` の応答（空のものも）は送る（除くのは `error` だけ）
- `model` には長さの制限を付けない（許可の一覧と比べるだけで、DB に問い合わせないため）。空の文字列は 400。`content` の「空白だけ」は Python の `strip()` で判断する（全角の空白も空白として 422）
- 会話の作成の本文 `{}` は必須（本文がないと 422）
- 通信が切れたとき・取り消されたときは、ストリーミングの応答（`ConversationStreamResponse`）の後始末で、取り消されないように守りながら（shield）、Ollama への要求を閉じる・まだ保存していなければ `interrupted` で保存する・作成中の登録を外す、を必ず行う
- OpenAPI に 200 の型を載せるため、`response_model=ChatStreamLine` と、ドキュメント用の `response_class` を指定し、実際の応答は `ConversationStreamResponse` で返す（StreamingResponse のままでは型が壊れた形で載るため）
- NUL 文字の確認（`reject_nul`）は `app/schemas/validators.py` に移し、admin とチャットで共通に使う
- 本物の Ollama で、2つのモデルの応答と、Vite を経由して通信を切ったときの `interrupted` の保存を確かめた（2026-11-14）

## 9. LLM のファイルからの取り込みと削除（フェーズ24。2026-12-08、ユーザーと決定）

作業ブランチは `feature/24-llm-import`（`phase/24` へマージ）。画面は `12_screen_chat.md` の「8.」、backend の設定とマウントは `08_backend_additions.md` の「15.」。

### 決定事項

- 管理者がダウンロードした GGUF のファイルを決まったフォルダ（ホストの `data\llm-import`）に置き、管理画面で選んで Ollama に取り込む。Ollama はフォルダを見張らないので、置いただけでは一覧に出ない（「取り込む」の操作が要る）
- LLM の一覧の画面から、LLM を削除できるようにする（今は `ollama rm` のコマンド）
- モデルの名前は、画面がファイル名から案を作り、管理者が直せる
- 入手元の URL・ライセンスのメモは残さない（今までどおり手順書の決まりで別に記録する）
- 置いた元のファイルは、アプリは読むだけで消さない。取り込んだあとは管理者が手で消してよい（Ollama の中に写しができるため）
- 今の入れ方（`setup-models.ps1`・`ollama pull`）も残す。どちらで入れた LLM も同じに扱う
- 埋め込みのモデル（`EMBEDDING_MODEL`。`granite-embedding:278m`）は対象にしない（LLM の一覧に出ないので、削除もできない）

### 試しの結果（2026-12-08、Ollama 0.40.16。Git に含めない記録は `data/ollama-trial/RESULT.md`）

- `POST /api/blobs/sha256:<ハッシュ>` にファイルを送り（491MB で 8 秒）、`POST /api/create` に `files` で渡すと、数秒でモデルができる。`/api/tags` に `capabilities`・`parameter_size` 付きで出る
- 会話の形式（テンプレート）は、Qwen2.5 0.5B（GGUF の中の Jinja）・SmolLM2 360M（ChatML）とも、指定しなくても自動で正しく付いた。テンプレートの入力欄は作らない
- Ollama は、すでにある名前で `create` すると、黙って上書きする → backend で、すでにある名前を拒む
- GGUF でないファイルは 500（`unsupported file type ...`）、使えない名前は 400（`invalid model name`）

### API

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/admin/llm-imports` | 取り込めるファイルの一覧 |
| POST | `/api/admin/llm-imports` | ファイルを Ollama に取り込む |
| DELETE | `/api/admin/llm-models/{name}` | LLM を Ollama から削除する |

いずれも管理者だけ（一般ユーザーは 403、ログインしていなければ 401）。

### 取り込めるファイルの一覧：`GET /api/admin/llm-imports`

```json
[{ "file_name": "qwen2.5-0.5b-instruct-q4_k_m.gguf", "size": 491400032, "modified_at": "2026-12-07T14:59:00Z" }]
```

- フォルダ（`LLM_IMPORT_DIR`）の直下の、拡張子が `.gguf`（大文字・小文字を問わない）のふつうのファイルだけ。フォルダの中のフォルダ・シンボリックリンク・名前が `.` で始まるものは出さない
- `size` はバイト、`modified_at` はファイルの更新日時（UTC）。並び順はファイル名の順（コードポイントの順）
- フォルダがないときは空の配列。Ollama は呼ばない

### 取り込み：`POST /api/admin/llm-imports`

```json
{ "file_name": "qwen2.5-0.5b-instruct-q4_k_m.gguf", "model_name": "qwen2.5-0.5b-instruct-q4_k_m" }
```

- `file_name`：1〜255 文字、NUL 文字は 422。上の一覧に出るファイルでなければ 404（「ファイルがありません：○○」）。`/` や `..` を含む名前も一覧に出ないので 404 になる
- `model_name`：1〜200 文字。英小文字・数字・`.`・`_`・`-` で、先頭は英小文字か数字。後ろに `:` とタグ（同じ文字）を 1 つ付けられる（`qwen-ja:q4`）。違えば 422（「モデル名は、英小文字・数字・「.」「_」「-」で入力してください（「:」のあとにタグを付けられます）」）。タグがなければ `:latest` を付けた名前にする（Ollama と同じ）
- 成功したら 201。取り込んだ LLM を、LLM の一覧（`GET /api/admin/llm-models`）の 1 件と同じ形で返す（`project_count` は 0）

処理の順：

1. 取り込みは 1 件ずつにする（backend の中のロック）。ほかの取り込みの途中なら、待たずに 409（「ほかの取り込みが進んでいます。終わってからもう一度試してください」）
2. Ollama の `/api/tags` で、同じ名前のモデル（埋め込み専用のモデルも含む）がないかを確かめる。あれば 409（「同じ名前のモデルがすでにあります：○○」）
3. ファイルの SHA-256 を計算する（スレッドで読む）
4. Ollama にその中身がなければ（`HEAD /api/blobs/sha256:<ハッシュ>` が 404）、`POST /api/blobs/sha256:<ハッシュ>` でファイルを少しずつ送る
5. `POST /api/create`（`{"model", "files": {"<ファイル名>": "sha256:<ハッシュ>"}, "stream": false}`）
6. `/api/tags` で、できたモデルを確かめる。`capabilities` に `completion` がなければ（埋め込み専用の GGUF など）、Ollama から消して 400（「LLM として使えないモデルです（埋め込み専用など）。取り込みを取り消しました」）
7. 操作ログを記録して、201 を返す

エラー：

- Ollama に接続できない・タイムアウト・想定しない応答（2・4・6 の段階）：503（「Ollama に接続できません」）
- `create` で Ollama がエラー（`{"error": "..."}` の 400・500）を返したとき（`error` のない応答・JSON でない応答は、想定しない応答として 503）：400（「Ollama が取り込めませんでした：○○」。○○ は Ollama のメッセージ。500 文字までにする）。GGUF でないファイル・Ollama が受け付けない名前など
- ファイルを読めなかったとき（途中で消された・権限がないなど）：400（「ファイルを読めませんでした：○○」。○○ はファイル名）
- タイムアウト：送る（4）と作る（5）は、次のデータまで 600 秒（ほかは今の Ollama の設定）
- 取り込んだあとに操作ログを記録できなかったときは、決まり（`24_api_usage_audit.md` の「4.」）どおり操作を失敗（500）にする。Ollama にできたモデルは残る（一覧に出るので、削除できる）

### 削除：`DELETE /api/admin/llm-models/{name}`

- `name` は LLM の名前（`qwen2.5:0.5b`。`/` を含む名前（`hf.co/...`）もあるので、パスの残り全部を名前とする）
- Ollama の LLM の一覧（`completion` を持つもの）になければ 404（「LLM がありません：○○」）。埋め込み専用のモデルは、ここで 404 になる
- Ollama の `DELETE /api/delete`（`{"model": "<名前>"}`）を呼ぶ。Ollama が 404 なら 404（上と同じ）。接続できない・タイムアウト・そのほかのエラーは 503（「Ollama に接続できません」）
- 成功したら 204
- プロジェクトの許可は消さない（今と同じく、プロジェクトの詳細で「（Ollama にありません）」と出るので、外してもらう）。そのモデルで作った会話・メッセージも残る

### 操作ログ（`24_api_usage_audit.md` の「4.」に足す）

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `admin.llm_model.import` | LLM の取り込み | ー | ー | `{"name", "file_name", "size"}` |
| `admin.llm_model.delete` | LLM の削除 | ー | ー | `{"name", "project_count"}`（削除したときに許可していたプロジェクトの数） |

### 型の名前（Pydantic）

- `LlmImportFile`（一覧の 1 件）、`LlmImportRequest`（取り込みの本文）。取り込みの応答は今の `LlmModel`（一覧の 1 件）を使う

### テスト

- `OllamaClient`：取り込み（blob があるときは送らない・ないときは送る・`create` のエラーのメッセージ・接続の失敗）、削除（404・接続の失敗）、全部のモデルの名前の一覧（埋め込み専用も含む）を `MockTransport` で確かめる
- API：一覧（`.gguf` だけ・フォルダや隠しファイルを除く・フォルダがないときの空・並び）、取り込み（201 と応答・タグのない名前に `:latest`・同じ名前の 409・取り込み中の 409・ないファイルの 404・名前の 422・`completion` がないときの 400 と削除・Ollama のエラーの 400・503・操作ログ）、削除（204・404・503・操作ログの `project_count`）、一般ユーザーの 403。取り込みのフォルダはテストの一時フォルダにし、Ollama は偽物に差し替える
- 本物の Ollama では、作業の検証で、試しの GGUF（`data/ollama-trial/`）を画面から取り込み、チャットで返事が返ること、削除できることを確かめる

### 実装で決めた点（`feature/24-llm-import`、2026-12-08）

- 取り込みの応答の型は、今の LLM の一覧の 1 件の型 `AdminLlmModel`（上の「型の名前」の `LlmModel` は、この名前のこと）
- モデル名に `:latest` を付けたあとの長さも 200 文字までにする（許可の表の列に入るように）。超えたら 422（「モデル名は、タグ（付けないときは「:latest」）を含めて 200 文字以内にしてください」）
- 削除の API も、ほかの状態を変える API と同じく `Content-Type: application/json` が要る（CSRF 対策。なければ 415）
- LLM として使えないモデルを Ollama から消せなかったときは、ログに出し、利用者には 400（LLM として使えない）を返す（消せなかったモデルは LLM の一覧に出ない）
- ファイルを読めないこと（`OSError`）は、ハッシュの計算と blob を送る間で受け止める。blob を送る前にファイルを開くので、開けなければ Ollama には送らない
- ファイルを開くときはシンボリックリンクをたどらない（`O_NOFOLLOW`。一覧を作ったあとにリンクへ差し替えられても、フォルダの外を読まない。開けなければ「ファイルを読めませんでした」）。一覧からファイルを探す処理もスレッドで行う（レビューの指摘）
- 取り込みのリクエストが途中で打ち切られたとき、スレッドで計算中のハッシュは最後まで続く（ロックは先に外れる）。影響が小さいので、そのままにする（レビューの任意の指摘）
