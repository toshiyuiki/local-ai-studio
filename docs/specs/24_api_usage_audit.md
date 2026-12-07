# 24. API：利用量・操作ログ

> ステータス：たたき台（2026-11-21 作成）

フェーズ6で作る API の仕様。テーブルの定義は `34_data_usage_audit.md`、画面は `15_screen_usage_audit.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に従う。

## 1. 決定事項（`feature/6-usage-log-spec`、2026-11-21）

| 項目 | 決定 | 理由 |
|---|---|---|
| 利用量の上限（`40_auth_permission.md` の Q4） | 設けない。代わりに利用量を画面に表示する | 利用者が 2〜3 人のモックで、上限で止める必要がないため。使われ方は表示で分かる |
| 利用量を見られる人 | 管理者はすべてのユーザー・プロジェクトの分、一般ユーザーは自分の分だけ | 管理者が全体の使われ方を、利用者が自分の使い方を確かめられるようにするため |
| 利用量の数え方 | チャット・RAG の送信数、応答のトークン数（Ollama が返す数）、画像の生成数・枚数 | 送信数・生成数は今あるデータから数えられる。トークン数は CPU の負荷の目安になる。トークン数は列を足したあとの分だけ数える |
| 利用量の集計のしかた | 集計用のテーブルは作らず、`messages`・`image_generations`・`generated_images` から、見るたびに集計する | データが少ないモックでは、集計のテーブルを作るほどの重さがない。表示と記録がずれない |
| 操作ログ（`40_auth_permission.md` の Q5） | ログインの成功・失敗・ログアウト、パスワードの変更、管理者の変更の操作、AI 機能の利用の操作（送信・生成・会話の作成・変更・削除など）を記録する。見るだけの操作（GET）は記録しない | 社内利用の監査で「誰がいつ何をしたか」を追えるようにするため。見るだけの操作まで記録すると量が多く、役に立ちにくい |
| 操作ログの見かた | 管理画面で、管理者が期間・ユーザー・操作の種類で絞り込んで見る | SQL を使わずに確かめられるようにするため |
| 操作ログに残さないもの | パスワード、メッセージの本文、プロンプト、文書の本文（`34_data_usage_audit.md` の「2.」） | 本人だけが見られるデータを、管理者が操作ログから見られないようにするため（`40_auth_permission.md` の「6.」） |
| SSO（`00_overview.md` の Q5） | 使わない。今のログイン ID とパスワードのログインのまま | 2〜3 人のモックで、社内のアカウントと結びつける必要がないため |

## 2. 利用量

| メソッド | パス | 内容 | 使える人 |
|---|---|---|---|
| GET | `/api/admin/usage` | すべてのユーザー・プロジェクトの利用量 | 管理者 |
| GET | `/api/auth/me/usage` | 自分の利用量（プロジェクトごと） | ログインしたユーザー |

### 問い合わせの項目

| 項目 | 内容 |
|---|---|
| `from` | 期間の始まり（ISO 8601 の日時。タイムゾーンつき）。必須。この日時を含む |
| `to` | 期間の終わり（同上）。必須。この日時を含まない |
| `project_id` | プロジェクトで絞り込む（`/api/admin/usage` だけ）。省略したらすべて |
| `user_id` | ユーザーで絞り込む（`/api/admin/usage` だけ）。省略したらすべて |

- `from` が `to` と同じかあとのとき、期間が 400 日より長いときは 422
- 画面は、ブラウザのタイムゾーンで「月の初めの 0 時」などを作って送る（日付の区切りを backend で決めないため）

### 応答

```json
{
  "rows": [
    {
      "project_id": 1,
      "project_name": "サンプルプロジェクト",
      "user_id": 2,
      "login_id": "taro",
      "display_name": "山田太郎",
      "chat_messages": 12,
      "rag_messages": 3,
      "prompt_tokens": 5400,
      "completion_tokens": 2100,
      "image_generations": 4,
      "images": 6
    }
  ],
  "total": {
    "chat_messages": 12,
    "rag_messages": 3,
    "prompt_tokens": 5400,
    "completion_tokens": 2100,
    "image_generations": 4,
    "images": 6
  }
}
```

| 項目 | 数え方（期間は、それぞれの行の `created_at` で決める） |
|---|---|
| `chat_messages` | チャットの会話（`kind` が `chat`）の、ユーザーのメッセージの数 |
| `rag_messages` | RAG の会話（`kind` が `rag`）の、ユーザーのメッセージの数 |
| `prompt_tokens`・`completion_tokens` | チャット・RAG の応答のトークン数の合計（空の行は 0 として足す） |
| `image_generations` | 完了（`completed`）した生成の数 |
| `images` | 完了した生成の画像の枚数（`generated_images` の行の数） |

- 1行は「プロジェクト × ユーザー」。期間の中に、どれか1つでも 1 以上の値がある組だけを返す。並び順はプロジェクトの名前の順、同じプロジェクトの中はログイン ID の順
- 削除した会話・生成、アーカイブしたプロジェクト、無効にしたユーザー、メンバーから外れたユーザーの分も数える（使った事実は変わらないため）
- 停止・エラーになった送信も、送信の数に数える。失敗・取り消した生成は数えない
- `/api/auth/me/usage` は、自分（`user_id` がログイン中のユーザー）の行だけを返す。形は同じ（`user_id`・`login_id`・`display_name` は自分の値）。メンバーから外れたプロジェクト・アーカイブしたプロジェクトの分も返す（プロジェクトの名前が見えるだけで、データは見えない）

### 実装で決めた点（`feature/6-usage`、2026-11-21）

- 期間の 422 は操作ログと同じ関数（`app/schemas/query.py` の `validate_period`。`schemas/audit.py` から移した）で確かめる。ちょうど 400 日は通る。利用量では `from`・`to` が必須なので、片方がないときも 422。`project_id`・`user_id` は 1〜bigint の最大値
- `/api/auth/me/usage` に `project_id`・`user_id` を送っても無視し、自分の分を返す（422 にはしない）
- 期間は、数えるものごとに、その行の `created_at` で決める（送信数はユーザーのメッセージ、トークン数は応答のメッセージ、生成数は `image_generations`、枚数は `generated_images`）。そのため期間の境目では、送信数とトークン数、生成数と枚数が別の期間に入ることがある
- どの値も 0 の組（応答だけがありトークン数が空、失敗した生成だけ、など）は行に出さない
- 並び順は、プロジェクトの名前（DB の照合順序）→ ログイン ID → `project_id` → `user_id`（名前が同じときに順番を変えないため）
- `total` は返した行を足したもの。行がなければすべて 0
- トークン数は、`OllamaClient.chat` の引数 `usage`（`OllamaChatUsage`）に、最後の行（`done: true`）の値を入れて受け取る。0〜2^31-1 の整数だけを使い、数がない・整数でない・範囲の外のときは空にする（応答はエラーにしない）。途中の行の数は使わない
- トークン数を入れるのは、完了（`completed`）で保存した応答だけ。最後の行を受け取ったあとに通信が切れて `interrupted` で保存した応答も空にする
- 送信・会話の API（`ChatMessage`・`RagMessage`）には、トークン数を出さない（画面で使わないため）

## 3. 操作ログ

| メソッド | パス | 内容 | 使える人 |
|---|---|---|---|
| GET | `/api/admin/audit-logs` | 操作ログの一覧（新しい順。`id` の大きい順） | 管理者 |

### 問い合わせの項目

| 項目 | 内容 |
|---|---|
| `from`・`to` | 期間（利用量と同じ。どちらも省略できる） |
| `user_id` | 操作したユーザーで絞り込む |
| `action` | 操作の種類で絞り込む。前方一致（例：`admin.` で管理者の操作すべて） |
| `project_id` | プロジェクトで絞り込む |
| `before_id` | この ID より前（小さい ID）の行だけを返す。「さらに読み込む」に使う |
| `limit` | 返す行の数。1〜200、既定 100 |

- 操作ログは増え続けるため、一覧の API としては例外的にページ分けをする（`20_api_auth_user_project.md` の「1.」の「ページ分けをしない」の例外）
- 次の行があるかは、返した行の数が `limit` と同じかで画面が判断する

### 応答

```json
[
  {
    "id": 120,
    "created_at": "2026-11-21T10:00:00Z",
    "user_id": 1,
    "login_id": "admin",
    "display_name": "管理者",
    "action": "admin.project.update",
    "project_id": 1,
    "project_name": "サンプルプロジェクト",
    "target_type": "project",
    "target_id": 1,
    "detail": { "features": { "image": true } }
  }
]
```

- `display_name`・`project_name` は、今の値（ユーザー・プロジェクトの行から読む）。ユーザーがいない（ログインの失敗）・プロジェクトに関わらない操作では `null`

## 4. 記録する操作

### 記録のしかた

- 操作と同じトランザクションで1行を足す。操作が失敗した（4xx・5xx になった）ときは記録しない（ログインの失敗だけは例外で、記録してからエラーを返す）
- 記録を足せなかった（DB のエラー）ときは、操作も失敗にする（操作の記録が抜けないようにするため）
- ストリーミングの送信は、ユーザーのメッセージを保存するときに記録する（応答が停止・エラーになっても、記録は残る）

### 操作の一覧

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `auth.login` | ログイン | ー | ー | `{}` |
| `auth.login_failed` | ログインの失敗（ID・パスワードの違い、無効なユーザー） | ー | ー | `{"reason": "invalid_credentials"}` か `{"reason": "inactive"}` |
| `auth.logout` | ログアウト | ー | ー | `{}` |
| `auth.password_change` | 自分のパスワードの変更 | ー | ー | `{}` |
| `admin.user.create` | ユーザーの作成 | ー | user | `{"login_id", "display_name", "role"}` |
| `admin.user.update` | ユーザーの変更 | ー | user | 変えた項目と新しい値（`display_name`・`role`・`is_active`）。パスワードを再設定したら `"password_reset": true` |
| `admin.project.create` | プロジェクトの作成 | 作ったもの | project | `{"name", "description", "features"}` |
| `admin.project.update` | プロジェクトの変更（アーカイブを含む） | 対象 | project | 変えた項目と新しい値（`name`・`description`・`features`・`is_archived`） |
| `admin.member.add` | メンバーの追加 | 対象 | user | `{}` |
| `admin.member.remove` | メンバーから外す | 対象 | user | `{}` |
| `admin.project_llm_models.update` | 利用できる LLM の設定 | 対象 | ー | `{"added": [...], "removed": [...]}` |
| `admin.llm_model.import` | LLM のファイルからの取り込み（フェーズ24。`21_api_llm_chat.md` の「9.」） | ー | ー | `{"name", "file_name", "size"}` |
| `admin.llm_model.delete` | LLM の削除（フェーズ24） | ー | ー | `{"name", "project_count"}` |
| `admin.project_image_models.update` | 利用できる画像生成モデルの設定 | 対象 | ー | 同上 |
| `admin.project_loras.update` | 利用できる LoRA の設定 | 対象 | ー | 同上 |
| `admin.project_knowledge_bases.update` | 利用できるナレッジの設定 | 対象 | ー | `{"added": [ID...], "removed": [ID...]}` |
| `admin.knowledge_base.create` | ナレッジの作成 | ー | knowledge_base | `{"name", "description"}` |
| `admin.knowledge_base.update` | ナレッジの変更（アーカイブを含む） | ー | knowledge_base | 変えた項目と新しい値 |
| `admin.document.create` | 文書の登録 | ー | document | `{"knowledge_base_id", "name"}`（`name` は文書のファイル名） |
| `admin.document.delete` | 文書の削除 | ー | document | `{"knowledge_base_id", "name"}`（`name` は文書のファイル名） |
| `admin.document.retry` | 埋め込みのやり直し | ー | document | `{"knowledge_base_id"}` |
| `chat.conversation.create` | チャットの会話の作成 | 対象 | conversation | `{}` |
| `chat.conversation.update` | チャットの会話のタイトルの変更 | 対象 | conversation | `{}`（タイトルは入れない） |
| `chat.conversation.delete` | チャットの会話の削除 | 対象 | conversation | `{}` |
| `chat.message.send` | チャットの送信 | 対象 | conversation | `{"model"}` |
| `rag.conversation.create` | RAG の会話の作成 | 対象 | conversation | `{"knowledge_base_id"}` |
| `rag.conversation.update` | RAG の会話のタイトルの変更 | 対象 | conversation | `{}` |
| `rag.conversation.delete` | RAG の会話の削除 | 対象 | conversation | `{}` |
| `rag.message.send` | RAG の送信 | 対象 | conversation | `{"model", "knowledge_base_id"}` |
| `image.generation.create` | 画像の生成の作成 | 対象 | image_generation | `{"model", "loras": [名前...], "batch_size"}` |
| `image.generation.cancel` | 生成の取り消し | 対象 | image_generation | `{}` |
| `image.generation.delete` | 生成の削除 | 対象 | image_generation | `{}` |
| `admin.project_image_libraries.update` | 利用できる画像ライブラリの設定（フェーズ7） | 対象 | ー | `{"added": [ID...], "removed": [ID...]}` |
| `admin.image_library.create` | 画像ライブラリの作成（フェーズ7） | ー | image_library | `{"name", "description"}` |
| `admin.image_library.update` | 画像ライブラリの変更（アーカイブを含む。フェーズ7） | ー | image_library | 変えた項目と新しい値 |
| `admin.library_image.create` | 画像の登録（フェーズ7） | ー | library_image | `{"library_id", "name"}` |
| `admin.library_image.delete` | 画像の削除（フェーズ7） | ー | library_image | `{"library_id", "name"}` |
| `admin.library_image.retry` | 特徴のやり直し（フェーズ7） | ー | library_image | `{"library_id"}` |
| `image_search.search` | 画像検索（フェーズ7） | 対象 | image_library | `{"mode", "result_count"}` |
| `model3d.item.create` | 3D モデルの作成（フェーズ9） | 対象 | model3d_item | `{"glb_size"}` |
| `model3d.item.update` | 3D モデルの名前の変更（フェーズ9） | 対象 | model3d_item | `{}`（名前は入れない） |
| `model3d.item.delete` | 3D モデルの削除（フェーズ9） | 対象 | model3d_item | `{}` |
| `sound.generation.create` | 効果音の生成の作成（フェーズ10） | 対象 | sound_generation | `{"seconds", "steps"}` |
| `sound.generation.cancel` | 効果音の生成の取り消し（フェーズ10） | 対象 | sound_generation | `{}` |
| `sound.generation.delete` | 効果音の生成の削除（フェーズ10） | 対象 | sound_generation | `{}` |
| `voice.generation.create` | ボイスの生成の作成（フェーズ11） | 対象 | voice_generation | `{"voice", "style", "text_length"}` |
| `voice.generation.cancel` | ボイスの生成の取り消し（フェーズ11） | 対象 | voice_generation | `{}` |
| `voice.generation.delete` | ボイスの生成の削除（フェーズ11） | 対象 | voice_generation | `{}` |

- 「変えた項目」は、送られてきた項目のうち、値が今と違うものだけ。何も変わらなかったら記録しない
- 許可の設定（`*.update`）で、追加・削除がどちらもないときは記録しない
- ログインの失敗の `login_id` は入力された値（「`34_data_usage_audit.md`」の「1.」）。ログイン ID に当たるユーザーがいれば `user_id` を入れる
- フェーズ7の操作（`admin.project_image_libraries.update` から `image_search.search` まで）の決まりは `25_api_image_search.md` の「7.」を参照
- フェーズ9の操作（`model3d.item.*`）の決まりは `26_api_model3d.md` の「6.」を参照（作成は保存できたときだけ記録する。名前と台本は入れない。ファイルの取得と LLM 用の説明の取得は記録しない）
- フェーズ10の操作（`sound.generation.*`）の決まりは `27_api_sound.md` の「7.」を参照（説明（プロンプト）は入れない。音の取得は記録しない）
- フェーズ11の操作（`voice.generation.*`）の決まりは `28_api_voice.md` の「7.」を参照（文章は入れず文字数だけ。声の一覧・音の取得は記録しない）
- `admin.project.create`・`admin.project.update` の `features` には、フェーズ9で `model3d`、フェーズ10で `sound`、フェーズ11で `voice` が加わる（`26_api_model3d.md`・`27_api_sound.md` の「3.」、`28_api_voice.md` の「4.」）
- 作業者（埋め込み・画像生成・画像の特徴・効果音・ボイス）の処理は記録しない（利用者の操作ではないため。結果は `documents`・`image_generations`・`library_images`・`sound_generations`・`voice_generations` の状態で分かる）
- 起動時の最初の管理者の作成は記録しない

### 実装で決めた点（`feature/6-audit-log`、2026-11-21）

一覧（「3.」）：

- 期間の 422（`from` が `to` と同じかあと、400 日より長い）は、`from` と `to` の両方を送ったときだけ確かめる。タイムゾーンのない日時は 422
- `action` は 64 文字まで、NUL 文字は 422。前方一致では `_`・`%`・`\` を文字そのものとして比べる（`auth.login_` は `auth.login_failed` だけに当たる）
- `user_id`・`project_id`・`before_id` は 1〜bigint の最大値（外れたら 422）
- `target_type` の型は `str | None`（`Literal` にするのは `action` だけ）
- 索引 `(action, id)` は普通の B-tree。DB の照合順序によっては前方一致（LIKE）に使われないが、件数が少ないため問題にしない

記録（「4.」）：

- ログインの失敗の `reason` は、パスワードが合っていてユーザーが無効なときだけ `inactive`。パスワードが違えば、無効なユーザーでも `invalid_credentials`。入力したログイン ID は、NUL 文字を取り除いてから先頭 32 文字で切る（NUL は DB に入れられないため）
- `auth.logout` は、有効なセッション（期限内・ユーザーが有効）を消したときだけ記録する。Cookie がない・期限切れのログアウト（204）は記録しない。同じセッションのログアウトが同時に来たときは、セッションの行を実際に消したほうだけが記録する
- 会話のタイトルの変更は、同じタイトルを送っても毎回記録する（「変えた項目だけ」の決まりは管理者の変更の操作のもの。`updated_at` も今までどおり変わる）
- 文書の削除・会話の削除・メンバーから外す操作が同時に重なり、確かめたあとにほかのリクエストが先に消していたら、204 は返すが記録しない（DELETE・UPDATE の文で変えた行の数を見る。会話は `deleted_at` が空の行だけを変える）。同じ操作が2行記録されないようにするため
- 許可の設定の `added`・`removed` は小さい順（名前・ID の順）。比べるのは、ロックを取ったあとに読み直した今の許可
- `admin.project.update` の `features` は、送った機能のうち値が変わったものだけ（例：`{"features": {"image": true}}`）。`admin.project.create` の `features` は chat・image・rag をすべて入れる
- `admin.project.create`・`admin.project.update` の `project_id` には、そのプロジェクトの ID を入れる。ユーザー・ナレッジ・文書の操作では空
- 作った行の ID を `target_id` に入れるため、先にフラッシュする（`app/db/commit.py` の `flush_or_raise`。一意制約の違反の扱いは今までどおり）
- 別の DB のセッションで記録する処理（ストリーミングの送信、生成の取り消し）には、ユーザーの行の代わりに ID とログイン ID（`AuditActor`）を渡す
- 記録を足せなかった（DB のエラー）ときは、同じトランザクションのため操作も 500 になり、何も残らない

## 5. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| 期間の指定が正しくない（`from` が `to` 以後、400 日より長い） | 422 | （FastAPI の入力の確認のエラーの形） |

## 6. レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/admin/usage` | `AdminUsageQuery`（クエリ文字列） | `UsageReport` |
| `GET /api/auth/me/usage` | `UsagePeriodQuery`（クエリ文字列） | `UsageReport` |
| `GET /api/admin/audit-logs` | `AuditLogQuery`（クエリ文字列） | `list[AuditLog]` |

- `UsageReport` の行は `UsageRow`、合計は `UsageTotal`
- `AuditLog` の `action` は文字列の列挙（`Literal`）にし、frontend の型でも選択肢が分かるようにする。`detail` は `dict[str, Any]`

## 7. 実装の置き場所とテスト

- 操作ログの記録は `app/services/audit.py` の `record_audit(session, actor, action, ...)` にまとめ、各サービス（またはルーター）の変更の処理から、同じセッションで呼ぶ。コミットは今までどおり各処理で行う
- 利用量の集計は `app/services/usage.py`。SQL の集計（`GROUP BY project_id, user_id`）で行い、`/api/admin/usage` と `/api/auth/me/usage` で同じ関数を使う（自分の分は `user_id` を固定する）
- トークン数は、`OllamaClient` のストリーミングで最後の行（`done: true`）の `prompt_eval_count`・`eval_count` を受け取り、応答を保存するときに入れる

確かめること：

- 操作ログ：「4.」の操作ごとに1行が足されること（`action`・`project_id`・`target`・`detail`）。失敗した操作で記録されないこと、ログインの失敗が記録されること、パスワード・本文・プロンプトが `detail` に入らないこと、変わらない変更で記録されないこと
- 操作ログの一覧：絞り込み（期間・ユーザー・`action` の前方一致・プロジェクト）、`before_id` と `limit`、一般ユーザーの 403
- 利用量：数え方（チャット・RAG の区別、停止した送信も数える、完了した生成だけ数える、削除した会話・生成も数える）、期間の境目（`from` を含み `to` を含まない）、絞り込み、自分の分だけが返ること、一般ユーザーが `/api/admin/usage` で 403、期間の 422
- トークン数：最後の行の数が保存されること、停止・エラーの応答では空のこと
