# 25. API：画像ライブラリ・画像検索

> ステータス：たたき台（2026-11-25 作成）

フェーズ7で作る API の仕様。テーブルの定義は `35_data_image_search.md`、画面は `16_screen_image_search.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に従う。ナレッジの管理（`22_api_rag.md`）と同じ形にそろえ、違うところを中心に書く。

## 1. 決定事項（`feature/7-image-search-spec`、2026-11-25）

| 項目 | 決定 | 理由 |
|---|---|---|
| 機能 | 画像ライブラリ（画像の集まり）に画像を登録しておき、1枚の画像を入れて、似た画像を近い順に探す。検索の種類は「同じキャラ」と「類似画像」の2つで、1つの画面で切り替える | ユーザーと決めた（2026-11-25）。登録のデータと画面を1つで済ませるため |
| 同じキャラの検索のモデル | CLIP（`openai/clip-vit-base-patch32`。画像の特徴、512 次元） | 試し（2026-11-24。下の「試しの結果」）で、上位5件に同じキャラが入る割合が最も高かった（0.78）。独自のキャラでの精度は、作ったあとに実際の画像で確かめる |
| 類似画像の検索のモデル | DINOv2（`facebook/dinov2-base`。CLS の特徴、768 次元） | 試しで、加工した画像（トリミング・縮小・反転・色・画質・重ね書き）のどれでも元の画像が1位になり、しきい値で「ほぼ同じ」と「同じキャラの別の画像」を分けられた |
| 「ほぼ同じ」の判定 | 類似画像の検索で、スコアがしきい値（環境変数 `IMAGE_SIMILAR_THRESHOLD`、既定 0.80）以上の結果に印を付ける。同じキャラの検索には付けない | 試しで、0.81 のときの誤りが 276 件中 1 件。同じキャラの別の画像のスコアは最大 0.75 だった。実際の画像で見直せるよう、環境変数にする |
| モデルを動かす場所 | 新しいコンテナ `image-embedder`（CPU 版 PyTorch + transformers の小さな API）。backend は HTTP で呼ぶ（「2.」） | Ollama は画像の特徴を作れない。backend に PyTorch を入れると、backend のイメージが大きくなり、起動とテストが遅くなる。Ollama・ComfyUI と同じく、モデルを動かすものを別のコンテナに分け、テストでは偽物に差し替える |
| 画像の登録の権限 | 管理者だけ。ライブラリの作成・画像の登録・削除・プロジェクトへの割り当ては、管理者の API（`/api/admin/...`）で行う | ナレッジの文書と同じ（`40_auth_permission.md` の Q1）。ライブラリは複数のプロジェクトで共有されるため |
| 画像の送り方 | 画面で画像を base64 にして、`{name, data}` の JSON で1枚ずつ送る。`multipart/form-data` は使わない | ナレッジの文書と同じ（CSRF 対策の 415 に例外を作らない。python-multipart も不要）。何枚も選んだときは、画面が1枚ずつ順に送る（1つのリクエストを大きくしない） |
| 登録できる形式・大きさ | JPEG・PNG・WebP。1枚 10MB まで。1つのライブラリに 1,000 枚まで | 試しの画像の形式と、CPU・DB の大きさに見合う範囲。AVIF・GIF などは、画面の外で変換してから登録する |
| 特徴の作り方 | 裏で順に作る。登録の API は画像を保存してすぐ返し、backend の作業者が待っている画像を古い順に1枚ずつ `image-embedder` に送る（「4.」） | ナレッジの文書と同じ形。何百枚も登録したときにリクエストの中で待たないため（CPU で 1 枚 0.3〜1 秒ほど） |
| 検索 | その場で行う。検索の API が問い合わせの画像の特徴を `image-embedder` で作り、ライブラリの画像との距離を計算して結果を返す。問い合わせの画像と結果は保存しない | 1 枚 0.3 秒ほどで終わるため、ジョブにしなくてよい。履歴の画面は作らない（必要になったら追加する） |
| ベクトルの保存・検索 | pgvector の `vector(512)`・`vector(768)` の列。索引は作らず、コサイン距離（`<=>`）の近い順に上位 N 件（既定 20、最大 50）。スコアは「1 − コサイン距離」 | `35_data_image_search.md` を参照 |
| 利用量 | 数えない（利用状況の画面には出さない）。検索したことは操作ログに残す（「7.」） | 利用量の表（`24_api_usage_audit.md`）は会話・生成の行から数えていて、検索は行を残さないため。必要になったら追加する |
| 想定しない応答（`feature/7-image-search`、2026-11-25） | 検索で `image-embedder` が 5xx・形の違う応答・次元の違う特徴などを返したときも 503（「画像の特徴を作るサービスに接続できません」）にし、backend のログに出す | ユーザーと決めた。画像生成で ComfyUI の想定しない応答を 503 にしているのと同じ扱い（`23_api_image.md`）。利用者にできることは「しばらくして試す・管理者に伝える」で同じため、文言を分けない |

### 試しの結果（2026-11-24。参考）

`data/trial-images/`（キャラ2人 × 12 枚と、ほかの画像 22 枚）で試した。スクリプトは `data/similarity-trial/`（Git に含めない）。

| 特徴 | 同じキャラ：上位5件の正解の割合 | 類似画像：元の画像が1位 | 類似画像：しきい値と誤り（276 件中） | 同じキャラの別画像のスコアの最大 | 1 枚の秒（CPU） |
|---|---|---|---|---|---|
| CLIP（ViT-B/32） | **0.78** | 100% | 0.91・21 件 | 0.92 | 0.08 |
| DINOv2-base（CLS） | 0.56 | 100% | **0.81・1 件** | 0.75 | 0.22 |
| DINOv2-small（CLS） | 0.48 | 100% | 0.86・2 件 | 0.78 | 0.09 |
| pHash | ー | 93%（トリミングに弱い） | 0.75・36 件 | 0.75 | とても軽い |

- 同じキャラの上位5件の正解の割合は、でたらめに並べると約 0.24
- 試しのキャラは有名なキャラのため、CLIP が「キャラを知っている」ことで有利になっている可能性がある

## 2. `image-embedder` との接続

`image-embedder` は、このプロジェクトで作る小さな API（FastAPI）。コンテナの作りは `01_architecture.md`、ライブラリは `08_backend_additions.md` の「5.」を参照。

| 項目 | 内容 |
|---|---|
| 接続先 | 環境変数 `IMAGE_EMBEDDER_BASE_URL`（既定 `http://image-embedder:8000`） |
| 状態の確認 | `GET /health` → `{"status": "ok", "models": {"character": "openai/clip-vit-base-patch32", "similar": "facebook/dinov2-base"}}` |
| 特徴を作る | `POST /embed`（`{"image": "<base64>"}`）→ 下記 |
| タイムアウト | 接続は 5 秒、読み込みは 60 秒（1 枚 1 秒ほどだが、作業者と検索が重なると待つことがあるため） |

`POST /embed` の応答（200）：

```json
{
  "width": 1200,
  "height": 1600,
  "format": "PNG",
  "thumbnail": "<base64。長い辺 256px の WebP>",
  "character": [0.0123, "...512 個"],
  "similar": [0.0456, "...768 個"],
  "models": { "character": "openai/clip-vit-base-patch32", "similar": "facebook/dinov2-base" }
}
```

- 画像として読めない・対応していない形式なら 400（`{"detail": "invalid_image"}`）。受け付けるのは JPEG（Pillow が MPO と判定するものを含む。応答の `format` は `JPEG`）・PNG・WebP。画素数が 4,000 万を超えるときも 400（`{"detail": "too_many_pixels"}`。大きすぎる画像でメモリを使い切らないための上限。画像を全部読み込む前に、大きさだけを読んで確かめる）
- 特徴は長さ 1 に正規化して返す（backend は、すべて 0 の特徴を想定しない応答として扱う）
- 画像は RGB にしてから特徴を作る（透明の部分は白で埋める）。EXIF の向きを反映する
- 1 件ずつ順に処理する（同時に来たリクエストは待たせる）。CPU を取り合わないようにするため
- モデルは起動時に読み込む。読み込みに失敗したら起動しない。モデルのファイルは、起動の前に `scripts/setup-models.ps1` で取得しておく（実行中にダウンロードしない。Hugging Face からのダウンロードが遅いため）
- `image-embedder` を呼ぶのは backend だけとする（利用者のブラウザからは呼ばない）

## 3. 画像ライブラリの管理（管理者）

ライブラリの情報：

```json
{
  "id": 1,
  "name": "キャラクター資料",
  "description": "公開済みのキャラクターのイラスト",
  "is_archived": false,
  "image_count": 24,
  "project_count": 1,
  "created_at": "2026-11-25T10:00:00Z",
  "updated_at": "2026-11-25T10:00:00Z"
}
```

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/admin/image-libraries` | ライブラリの一覧（アーカイブしたものも含む。ID の順） |
| POST | `/api/admin/image-libraries` | ライブラリの作成 |
| GET | `/api/admin/image-libraries/{library_id}` | ライブラリの情報 |
| PATCH | `/api/admin/image-libraries/{library_id}` | ライブラリの変更（名称、説明、アーカイブ） |
| GET | `/api/admin/image-libraries/{library_id}/images` | 画像の一覧（登録した順） |
| POST | `/api/admin/image-libraries/{library_id}/images` | 画像の登録 |
| DELETE | `/api/admin/image-libraries/{library_id}/images/{image_id}` | 画像の削除 |
| POST | `/api/admin/image-libraries/{library_id}/images/{image_id}/retry` | エラーになった画像の特徴をやり直す |
| GET | `/api/admin/image-libraries/{library_id}/images/{image_id}/thumbnail` | サムネイル（WebP） |
| GET | `/api/admin/image-libraries/{library_id}/images/{image_id}/original` | 元の画像 |
| GET | `/api/admin/projects/{project_id}/image-libraries` | プロジェクトに割り当てたライブラリの一覧 |
| PUT | `/api/admin/projects/{project_id}/image-libraries` | プロジェクトに割り当てるライブラリをまとめて設定する |

- 作成・変更・アーカイブ・割り当ての決まりは、ナレッジと同じ（`22_api_rag.md` の「3.」。「ナレッジ」を「画像ライブラリ」に読み替える）
  - 名称の 409：「この画像ライブラリ名はすでに使われています」
  - ライブラリがなければ 404（「画像ライブラリが見つかりません」）
  - 割り当て：存在しない ID は 400（「存在しない画像ライブラリがあります：3、5」）、新しく割り当てるものがアーカイブ済みなら 400（「アーカイブした画像ライブラリは割り当てられません：○○」）。`library_ids` は 0〜50 件
- `image_count`：画像の数（状態を問わない）。`project_count`：割り当てているプロジェクトの数
- アーカイブしたライブラリは、検索で使えなくなる（「6.」）。画像の登録・削除・やり直しは、アーカイブしていてもできる

### 画像の情報

```json
{
  "id": 7,
  "name": "chara_01.png",
  "content_type": "image/png",
  "byte_size": 524288,
  "width": 1200,
  "height": 1600,
  "status": "ready",
  "error_message": null,
  "created_at": "2026-11-25T10:00:00Z",
  "updated_at": "2026-11-25T10:00:05Z"
}
```

- `width`・`height` は `ready` になるまで `null`
- 画像のバイト列・サムネイル・特徴は一覧に含めない。画像はサムネイル・元の画像の API で取る

### 画像の登録：`POST .../images`

```json
{ "name": "chara_01.png", "data": "<base64>" }
```

- 201。登録した画像の情報（`status` は `pending`）を返す。特徴は裏で作る（「4.」）
- `name`：1〜200 文字。末尾が `.jpg`・`.jpeg`・`.png`・`.webp`（大文字・小文字は区別しない）でなければ 400（「登録できるのは JPEG・PNG・WebP の画像だけです」）。`/`・`\`・NUL 文字は 422
- `data`：base64（RFC 4648、改行なし。`data:` で始まる形は受け付けない）。正しい base64 でなければ 422。戻したバイト列が 1〜10,485,760 バイト（10MB）でなければ 400（「画像は 10MB までです」）
- 形式は、バイト列の先頭（JPEG：`FF D8 FF`、PNG：`89 50 4E 47 0D 0A 1A 0A`、WebP：`RIFF....WEBP`）で確かめ、`content_type` を決める。どれでもなければ 400（「登録できるのは JPEG・PNG・WebP の画像だけです」）。拡張子と中身が違っていても、中身の形式で保存する。画像として正しく読めるかは、作業者が確かめる（読めなければ `error`）
- 同じライブラリに同じ名前の画像があれば 409（「同じ名前の画像がすでにあります」）
- ライブラリの画像が 1,000 枚に達していたら 409（「1 つの画像ライブラリに登録できる画像は 1,000 枚までです」）
- JSON の本文は、base64 で約 14MB になる。backend では本文の大きさの上限を別に設けない（上の 10MB の確認で足りるため）

### 画像の削除：`DELETE .../images/{image_id}`

- 204。行を削除する。特徴を作っている途中でも削除できる（作業者は、保存の前に画像が残っているかを確かめる）
- 画像がない、またはパスのライブラリの画像でなければ 404（「画像が見つかりません」）

### やり直し：`POST .../images/{image_id}/retry`

- 本文は `{}`。`status` が `error` の画像を `pending` に戻し、`error_message` を空にする。200。画像の情報を返す
- `error` 以外の画像なら 409（「エラーになった画像だけやり直せます」）

### サムネイル・元の画像：`GET .../thumbnail`・`GET .../original`

- サムネイルは `image/webp`、元の画像は保存した `content_type` で、バイト列を返す
- `Cache-Control: private, max-age=3600`（同じ ID の画像は変わらないため）
- サムネイルは `ready` のときだけ。ほかは 404（「画像が見つかりません」）

## 4. 特徴を作る作業者

backend の起動時（lifespan）に、裏で動く作業（asyncio のタスク）を1つ始め、終了時に止める。ナレッジの埋め込みの作業者（`22_api_rag.md` の「4.」）と同じ流れで、別のタスクにする（Ollama と `image-embedder` は別のコンテナで、互いを待たせないため）。

1. 起動したときに、`processing` の画像を `pending` に戻す
2. `pending` の画像を ID の古い順に1枚取り出し、`processing` にする（行をロックして取り出す）
3. 画像のバイト列を `image-embedder` の `POST /embed` に送る
4. 返ってきたら、画像が残っていて `processing` のままかを確かめ（行をロックする）、`width`・`height`・`thumbnail`・2つの特徴とモデル名を入れて `ready` にする。画像が削除されていたら、何も保存しない
5. 失敗したら `error` にし、`error_message` に理由を入れる
6. 次の画像へ進む。`pending` の画像がなければ 3 秒待ってから確かめ直す

| 失敗の理由 | `error_message` |
|---|---|
| `image-embedder` に接続できない・タイムアウト | 画像の特徴を作るサービスに接続できません |
| 画像として読めない（`invalid_image`） | 画像として読み込めませんでした |
| 画素数が多すぎる（`too_many_pixels`） | 画像の画素数が多すぎます（4,000 万画素まで） |
| そのほか（想定しない応答・次元の違い・例外） | 画像の特徴を作れませんでした（想定しない例外はログに出す） |

- `image-embedder` を待つ間は、DB のトランザクションを終えておく
- 環境変数 `IMAGE_EMBEDDING_WORKER_ENABLED`（既定 `true`）が `false` なら作業者を始めない。テストでは `false` にし、1件を処理する関数を直接呼んで確かめる

## 5. プロジェクトの利用（変更）

### プロジェクトの機能に `image_search` を追加

- `features` に `image_search` を加える（`{"chat": true, "image": false, "rag": true, "image_search": true}`）。プロジェクトの作成・変更（`20_api_auth_user_project.md` の「5.」）の `features` でも受け付ける。省略したら今の値のまま（作成では `false`）
- 操作ログ（`admin.project.create`・`admin.project.update`）の `features` にも入る

### `GET /api/projects/{project_id}` に `image_libraries` を追加

```json
{
  "image_libraries": [{ "id": 1, "name": "キャラクター資料", "description": "公開済みのキャラクターのイラスト" }]
}
```

- プロジェクトに割り当てた、アーカイブしていないライブラリ（名前の順）。画像検索が無効なプロジェクトでも返す（ナレッジと同じ）

## 6. 画像検索

### 共通の確認（この順で行う）

1. ログインしている（401）
2. プロジェクトに参加していて、アーカイブされていない（404「プロジェクトが見つかりません」）
3. プロジェクトで画像検索が有効（403「この機能はこのプロジェクトでは使えません」）

### 検索：`POST /api/projects/{project_id}/image-search`

```json
{ "library_id": 1, "mode": "character", "image": "<base64>", "limit": 20 }
```

- `library_id`：プロジェクトに割り当てた、アーカイブしていないライブラリ。違えば 400（「この画像ライブラリは使えません」）
- `mode`：`character`（同じキャラ）か `similar`（類似画像）。ほかは 422
- `image`：登録と同じ決まり（base64、10MB まで、JPEG・PNG・WebP）。名前はないので、形式は中身だけで確かめる
- `limit`：1〜50。省略したら 20
- `image-embedder` に接続できない・タイムアウト・想定しない応答（5xx・形の違い・次元の違い）なら 503（「画像の特徴を作るサービスに接続できません」。想定しない応答は backend のログに出す）。画像として読めなければ 400（「画像として読み込めませんでした」。画素数が多すぎるときは「画像の画素数が多すぎます（4,000 万画素まで）」）

応答（200）：

```json
{
  "mode": "similar",
  "threshold": 0.8,
  "searched_count": 24,
  "results": [
    { "image_id": 7, "name": "chara_01.png", "width": 1200, "height": 1600, "score": 0.934, "is_near_duplicate": true }
  ]
}
```

- `results`：ライブラリの `ready` の画像を、スコアの高い順に `limit` 件まで。スコアが同じなら ID の小さい順
- `score`：「1 − コサイン距離」（-1〜1。小数第 3 位まで）。`mode` に合った特徴（`character` なら CLIP、`similar` なら DINOv2）で計算する
- `is_near_duplicate`：`similar` のときだけ、`score` がしきい値以上なら `true`。`character` のときは常に `false`
- `threshold`：`similar` のときはしきい値、`character` のときは `null`
- `searched_count`：比べた画像の数（ライブラリの `ready` の画像の数）。0 なら `results` は空
- 問い合わせの画像は保存しない（「1.」）
- 検索の間は DB のトランザクションを終えておく（`image-embedder` を待つため）

### ライブラリの画像の取得

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/projects/{project_id}/library-images/{image_id}/thumbnail` | サムネイル（WebP） |
| GET | `/api/projects/{project_id}/library-images/{image_id}/original` | 元の画像 |

- 共通の確認のあと、画像がそのプロジェクトに割り当てた、アーカイブしていないライブラリの `ready` の画像かを確かめる。違えば 404（「画像が見つかりません」）
- 返し方は管理者の API と同じ（「3.」）

## 7. 操作ログ（追加）

`24_api_usage_audit.md` の「4.」の表に足す。

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `admin.project_image_libraries.update` | 利用できる画像ライブラリの設定 | 対象 | ー | `{"added": [ID...], "removed": [ID...]}` |
| `admin.image_library.create` | 画像ライブラリの作成 | ー | image_library | `{"name", "description"}` |
| `admin.image_library.update` | 画像ライブラリの変更（アーカイブを含む） | ー | image_library | 変えた項目と新しい値 |
| `admin.library_image.create` | 画像の登録 | ー | library_image | `{"library_id", "name"}` |
| `admin.library_image.delete` | 画像の削除 | ー | library_image | `{"library_id", "name"}` |
| `admin.library_image.retry` | 特徴のやり直し | ー | library_image | `{"library_id"}` |
| `image_search.search` | 画像検索 | 対象 | image_library | `{"mode", "result_count"}` |

- 画像の登録は1枚ずつ記録する（何百枚も登録すると、操作ログもその数だけ増える）
- 検索は、結果を返せたときだけ記録する（400・503 は記録しない）。問い合わせの画像は入れない
- `target_type` に `image_library`・`library_image` を足す（`34_data_usage_audit.md`）。操作ログの画面の「対象」の表示（`15_screen_usage_audit.md`）にも足す

## 8. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| 画像ライブラリがない | 404 | 画像ライブラリが見つかりません |
| 画像がない | 404 | 画像が見つかりません |
| 名称が使われている | 409 | この画像ライブラリ名はすでに使われています |
| 同じ名前の画像がある | 409 | 同じ名前の画像がすでにあります |
| ライブラリの画像が上限 | 409 | 1 つの画像ライブラリに登録できる画像は 1,000 枚までです |
| エラー以外のやり直し | 409 | エラーになった画像だけやり直せます |
| 形式が違う | 400 | 登録できるのは JPEG・PNG・WebP の画像だけです |
| 大きすぎる | 400 | 画像は 10MB までです |
| 使えないライブラリで検索 | 400 | この画像ライブラリは使えません |
| 画像として読めない（検索） | 400 | 画像として読み込めませんでした |
| 画素数が多すぎる（検索） | 400 | 画像の画素数が多すぎます（4,000 万画素まで） |
| `image-embedder` に接続できない・想定しない応答（検索） | 503 | 画像の特徴を作るサービスに接続できません |
| 割り当て：存在しない ID | 400 | 存在しない画像ライブラリがあります：○、○ |
| 割り当て：アーカイブ済み | 400 | アーカイブした画像ライブラリは割り当てられません：○○ |

## 9. レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/admin/image-libraries` | ー | `list[ImageLibrary]` |
| `POST /api/admin/image-libraries` | `ImageLibraryCreate` | `ImageLibrary` |
| `GET /api/admin/image-libraries/{id}` | ー | `ImageLibrary` |
| `PATCH /api/admin/image-libraries/{id}` | `ImageLibraryUpdate` | `ImageLibrary` |
| `GET .../images` | ー | `list[LibraryImage]` |
| `POST .../images` | `LibraryImageCreate` | `LibraryImage` |
| `POST .../images/{id}/retry` | ー | `LibraryImage` |
| `GET /api/admin/projects/{id}/image-libraries` | ー | `list[ProjectImageLibrary]` |
| `PUT /api/admin/projects/{id}/image-libraries` | `ProjectImageLibrariesUpdate` | `list[ProjectImageLibrary]` |
| `POST /api/projects/{id}/image-search` | `ImageSearchRequest` | `ImageSearchResponse`（結果の行は `ImageSearchResult`） |
| `GET /api/projects/{id}/image-libraries/{library_id}/images`（フェーズ8） | ー | `list[ProjectLibraryImage]` |

## 10. 実装の置き場所とテスト

- `image-embedder` の呼び出しは `app/services/image_embedder.py` の `ImageEmbedderClient`（`OllamaClient`・`ComfyUIClient` と同じ形）。`AsyncClient` は lifespan で1つ作る。API から呼ぶときの 503 への変換は `app/api/image_embedder.py`
- 作業者は `app/services/image_embedding_worker.py`、ライブラリの管理は `app/services/image_libraries.py`、検索は `app/services/image_search.py`
- base64 と形式の確かめ方は、登録と検索で共通の関数にする。base64 は `app/schemas/validators.py` の `StrictBase64Bytes`（正しくなければ 422）、大きさと形式（中身の先頭のバイト列）は `app/services/image_files.py` の `check_image_data`、その例外の 400 への変換は `app/api/library_images.py` の `image_data_bad_request`（`refactor/7`）
- サムネイル・元の画像の返し方（`Cache-Control`）と、画像がないときの 404 は、管理者の API と画像検索の API で共通にする（`app/api/library_images.py`）。OpenAPI の content の `binary_content` は、`refactor/9` で生成画像・3D モデルと共通の `app/api/file_responses.py` へ移した
- 検索の種類の型（`SearchMode`）は `app/models/image_library.py` に置き、リクエスト・応答の型とサービスで共通に使う（`refactor/7`）。API の置き場所は `app/api/routes/admin_image_libraries.py`（管理者）・`admin_project_allowances.py`（割り当て。フェーズ19 で `admin_projects.py` から分けた）・`image_search.py`（検索・ライブラリの画像）
- テストでは `image-embedder` を偽物に差し替える（`tests/fake_image_embedder.py`。Ollama・ComfyUI と同じ考え方）。偽物は、決まった特徴（テストで距離を決められる値）を返す。本物は手動の動作確認だけで使う
- 検索の並び順・スコア・しきい値の印は、テスト用 DB に特徴を入れて確かめる（pgvector の距離の計算を含めて確かめるため）
- `image-embedder` のコード（`image-embedder/`）にも pytest のテストを置く。モデルを読み込まない形（特徴を作る部分を差し替える）で、入力の確認（base64・形式・画素数）・サムネイルの大きさ・応答の形を確かめる

## 11. 画像ライブラリの画像の一覧（利用者。フェーズ8で追加）

> 2026-11-26 決定（`feature/8-ui-spec`。同日ユーザーが確認）。画面は `16_screen_image_search.md` の「8.」。

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/projects/{project_id}/image-libraries/{library_id}/images` | ライブラリの `ready` の画像の一覧（登録した順） |

- 確認の順：「6.」の共通の確認（401・404・403）→ ライブラリがそのプロジェクトに割り当てられていて、アーカイブしていない（違えば 404「画像ライブラリが見つかりません」）
- 画像検索が無効なら 403（画像ライブラリの閲覧は画像検索の一部として扱う。17 の「1.」）
- 返すのは `ready` の画像だけ。項目は次のとおり（管理者の「画像の情報」から、状態・エラー・形式・バイト数・更新日時を除いたもの）

```json
[
  { "id": 7, "name": "chara_01.png", "width": 1200, "height": 1600, "created_at": "2026-11-25T10:00:00Z" }
]
```

- サムネイル・元の画像は、今の利用者の API（「6.」の「ライブラリの画像の取得」）を使う
- 件数は 1 ライブラリ 1,000 枚までなので、ページ分けはしない
- 見るだけの操作（GET）なので、操作ログは残さない（`24_api_usage_audit.md` の「1.」）。利用量にも数えない
- レスポンスの型：`list[ProjectLibraryImage]`
- 置き場所：`app/api/routes/image_search.py`（利用者の画像検索の API と同じ）、`app/services/image_libraries.py`。テストは、共通の確認、割り当てていない・アーカイブした・別のプロジェクトのライブラリの 404、`ready` 以外を返さないこと、並び
