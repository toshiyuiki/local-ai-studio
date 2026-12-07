# 26. API：3D モデル（Forma）

> ステータス：たたき台（2026-12-03 作成）

フェーズ9で作る API の仕様。テーブルの定義は `36_data_model3d.md`、画面は `18_screen_model3d.md` を参照。
共通のルール（パスの分け方、認証、エラーの形式、CSRF 対策の 415）は `20_api_auth_user_project.md` の「1.」「2.」に従う。画像生成（`23_api_image.md` の「6.」）と同じ形のところは、違うところを中心に書く。

## 1. 決定事項（`feature/9-model3d-spec`、2026-12-03）

| 項目 | 決定 | 理由 |
|---|---|---|
| 機能 | 利用者が、3D モデルの台本（Forma-Pipe という言語のテキスト）を画面に貼り付けて実行し、3D モデル（GLB）とプレビューの画像を作る。台本は、利用者が外部の LLM（ChatGPT・Claude など）に書いてもらう | ユーザーと決めた（2026-12-03）。この環境の LLM（`qwen2.5:0.5b` など）は小さく、台本を書けない見込みのため |
| 3D モデルを作る仕組み | Forma（`wrong-nebula/forma`。Rust だけで書かれた 3D の CAD エンジン。GPU を使わない）の版 `v0.4.2` | 台本から形を作るだけで、AI のモデルを動かさない。CPU だけで速く（ほとんど 1〜20ms）、メモリもほとんど使わない（`01_architecture.md` の前提に合う）。試しの結果は下の「試しの結果」 |
| 外部の LLM との連携 | アプリは外部の LLM を呼ばない。利用者が自分で外部の LLM と台本をやり取りし、台本を貼り付ける | `00_overview.md` の「7.」（外部クラウド LLM との連携はスコープ外）を変えずに済む。外部に送るのは、利用者が書いた形の説明だけ |
| Forma を動かす場所 | 新しいコンテナ `forma-runner`（このプロジェクトで作る小さな API。Python + FastAPI）。中で Forma のコマンド（CLI）を、台本 1 本ごとに別のプロセスで動かす（「2.」） | 試しで、くり抜きを重ねた台本は計算が終わらないことが分かった。Forma の HTTP サーバー（`forma-server`）には時間の上限がなく、こちらが待つのをやめても計算が続く。別のプロセスにすれば、時間を超えたら確実に止められる。image-embedder と同じく、backend とは別のコンテナにする |
| 上限 | 1 本の計算は 10 秒、メモリは 1GB、できた GLB は 10MB まで。台本は 20,000 文字まで | 試しで、ふつうの台本は 1 秒未満。止まらない台本も 10 秒で止められた。細分化を最大にすると 0.7 秒で 26.8MB の GLB ができたため、出力にも上限を付ける |
| ファイルの読み込み | 台本の `load(...)`・`import(...)`（別のファイルの形を読み込む命令）は使えない。forma-runner が台本の段階で拒否する | Forma のコマンドは、ファイルの読み込みが既定で有効なため（`forma-server` は無効にしている）。台本からファイルを書き出す命令はない |
| 呼び出し方 | その場で結果を返す（ジョブにしない）。作成の API が forma-runner を呼び、成功したら保存して返す。台本のエラーなら保存せず、Forma のエラーの文を返す | 計算はほとんど一瞬で、最大でも 10 秒のため。画像生成のようなジョブと作業者は要らない。失敗した台本は、直して何度も試すものなので残さない |
| 同時に動かす数 | forma-runner は 1 本ずつ順に計算する。同時に来たものは待たせる | CPU を取り合わないため（image-embedder と同じ）。利用者は 2〜3 人で、1 本は最大 10 秒 |
| 保存 | 台本・GLB・プレビューの画像・数値（寸法・頂点数など）を DB に保存する。「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も同じ）。削除しても行を残す | 生成画像と同じ（`23_api_image.md` の「1.」、`40_auth_permission.md` の「6.」） |
| プレビュー | Forma が作る PNG（512×512。正面・右・上・斜めの 4 方向を 1 枚に並べたもの）を保存する。画面では、GLB を回して見られる 3D 表示も出す（`18_screen_model3d.md`） | 試しで、エラーにならなくても形が違う（部品が浮く・穴が足りない）ことがあり、目で確かめるしかないため |
| 部品の数 | できた形が、つながっていない部品にいくつ分かれているか（`components`）を保存し、2 つ以上なら画面で知らせる | 試しで、部品が離れていても Forma はエラーにしなかった（Haiku の歯車は 21 個に分かれていた）。知らせるだけで、保存は止めない（わざと分けることもあるため） |
| ダウンロード | GLB と STL。STL は保存せず、ダウンロードのときに GLB から作る（forma-runner の「2.」の `POST /convert`） | GLB があれば STL は 1〜2ms で作れる（試しで確かめた）。DB を 2 倍使わない |
| LLM 用の説明 | 画面に「LLM 用の説明をコピー」を置く。中身は Forma の言語の説明（`forma spec`）に、試しで分かった注意を足したもの（「2.」の `GET /guide`） | 外部の LLM に最初に貼ってもらうため。試しで、説明だけでは書き方を誤ることが分かった（材質名を `"..."` で囲まない、行の終わりに `|` を置く） |
| 利用量 | 数えない（利用状況の画面には出さない）。作成・削除は操作ログに残す（「6.」） | 画像検索と同じ（`25_api_image_search.md` の「1.」）。CPU の負荷がほとんどないため |
| Forma のライセンス | GPL-3.0-or-later。Forma は改変せず、forma-runner のイメージを作るときに、決めた版のソースを GitHub から取ってビルドする。このリポジトリには Forma のコードを入れない | 別のプログラムとしてコマンドで呼ぶだけで、このプロジェクトのコードとはつなげないため |
| テスト | forma-runner を偽物に差し替える（Ollama・ComfyUI・image-embedder と同じ考え方）。forma-runner 自身のテストでは、本物の Forma のコマンドを動かす（「8.」） | Forma は小さく速いので、forma-runner のテストでは本物を使える |

### 試しの結果（2026-12-03。参考）

`feature/9-model3d-spec` の前に行った（試しのファイルは `data/forma-trial/`。Git に含めない）。

外部の LLM の代わりに、Forma の言語の説明（`forma spec` の 12 行）だけを渡したサブエージェント（Claude Sonnet・Haiku）に、8 題（机・マグカップ・本棚・歯車・L 字金具・卓上ライト・椅子・ボルト）の台本を書かせた。

| LLM | 1 回目 | エラーを返して 1 回直したあと | 画像で見て正しい形 |
|---|---|---|---|
| Sonnet | 0/8（材質名を引用符で囲まない 6、時間切れ 1、ねじの値 1） | 8/8 | 7/8（本棚が箱になった） |
| Haiku | 0/8（すべて、行の終わりに `|` を置く書き方） | 8/8 | 5/8（取っ手が浮く、歯が離れる、穴が足りない） |

- 計算の時間はほとんど 1〜20ms。最も重いもの（ボルト）で 0.65 秒、GLB は 1.6MB。GLB は 2KB〜1.6MB、PNG は 10〜60KB
- エラーは行番号つきの短い英文（例：`line 1: | twist(): unknown pipeline op 'twist'`）。そのまま LLM に返せば直せた
- くり抜き（`cut`）を重ねると計算が終わらない。穴 400 個は 30 秒を超え、Sonnet の 1 回目の歯車は 5 分を超えてもメモリを増やしながら計算を続けた（452MB）。分割数・並べる数・細分化などは Forma 自身に上限がある（例：`array` は 256 まで）
- 別のプロセスで動かし時間で止める形の試作では、止まらない台本が 10.01 秒で止まった
- Forma の公式の Dockerfile は、そのままではビルドできなかった（「2.」の「イメージの作り方」）

## 2. `forma-runner`

このプロジェクトで作る小さな API（FastAPI）。コンテナは `01_architecture.md`、ライブラリと設定値は `08_backend_additions.md` の「6.」を参照。backend だけが呼ぶ（利用者のブラウザからは呼ばない）。

| 項目 | 内容 |
|---|---|
| 接続先（backend の設定） | 環境変数 `FORMA_RUNNER_BASE_URL`（既定 `http://forma-runner:8000`） |
| タイムアウト（backend） | 接続は 5 秒、読み込みは 60 秒（1 本は最大 10 秒だが、ほかの人の計算を待つことがあるため） |

### API

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/health` | `{"status": "ok", "forma_version": "0.4.2"}` |
| GET | `/guide` | LLM 用の説明（`text/plain; charset=utf-8`。下の「LLM 用の説明」） |
| POST | `/eval` | 台本を計算する（下記） |
| POST | `/convert` | GLB を STL にする（下記） |

#### `POST /eval`

リクエスト：`{"script": "mug = cyl(0.04, 0.1, z0=0) | shell(0.004, open_top=true)"}`

応答（200）：

```json
{
  "glb": "<base64>",
  "preview_png": "<base64>",
  "stats": {
    "size": [0.116, 0.08, 0.1],
    "vertex_count": 410,
    "face_count": 820,
    "components": 1,
    "watertight": true
  },
  "warnings": ["part 'mug' has 1 micro-sliver faces"],
  "elapsed_ms": 16,
  "forma_version": "0.4.2"
}
```

処理の順：

1. 台本に `load(`・`import(`（間の空白を含む。正規表現 `(load|import)\s*\(`）があれば 400（`load_not_allowed`）。前の文字の境目（`\b`）は見ない。Forma は `1load(` を数の `1` と `load(` に分けて読むため、`\b` では拒否をすり抜けられた（`feature/9-forma-runner` のレビューで分かった）。名前の一部（例：`reload(`）も拒否するが、困らない
2. 一時フォルダに台本を書き、`forma eval --json --strict --out model.glb --render preview.png script.forma` を別のプロセスで動かす。時間（`FORMA_TIME_LIMIT_SEC`）を超えたらプロセスを止めて 400（`timeout`）。メモリは `RLIMIT_AS`（`FORMA_MEMORY_LIMIT_MB`）で制限する
3. 終了コードが 1・3（台本のエラー、すき間のない立体にならない）なら 400（`script_error`）。`message` は Forma のエラーの文（`--json` の出力の `error`。なければ `warnings` を `; ` でつないだもの（終了コード 3 のときは `error` がなく、理由が `warnings` に入る。例：`part 'a' invalid solid (...)`）。それもなければ標準エラー出力の先頭）。メモリの上限を含め、そのほかの異常な終わり方は 400（`crashed`）
4. GLB が `FORMA_MAX_OUTPUT_MB` を超えたら 400（`too_large`）
5. 数値（`stats`）は、書き出した GLB をもう一度 Forma で読み込んで（台本 `model = load("model.glb")` を forma-runner が作って動かす）取る。`--json` の結果の部品の一覧（`parts`）は名前の順で、どれが出力された部品かが分からないため。`size` は外形の寸法（メートル。x・y・z）。`warnings` は 1 回目の計算の `warnings`（最大 10 件、各 300 文字まで）
6. 一時フォルダを消す

- 1 本ずつ順に計算する（スレッドが 1 本の `ThreadPoolExecutor` を lifespan で作る。image-embedder と同じ）
- エラーの応答（400）：`{"detail": {"code": "script_error", "message": "line 2: expected RParen, got Eof"}}`。`code` は `load_not_allowed`・`timeout`・`script_error`・`crashed`・`too_large`。`message` は 1,000 文字まで（超えたら切る）
- 台本の形（文字列でない・空・20,000 文字を超える・NUL 文字）は 422（FastAPI の標準）

#### `POST /convert`

- リクエスト：`{"glb": "<base64>", "format": "stl"}`（`format` は今は `stl` だけ）
- 一時フォルダに GLB を書き、`model = load("model.glb")` の台本で `forma eval --out model.stl` を動かす（時間・メモリの上限は `/eval` と同じ）
- 応答（200）：`{"data": "<base64>"}`（バイナリの STL）
- GLB として読めないときは 400（`{"detail": {"code": "invalid_glb", "message": "..."}}`）。時間切れ・異常終了も `/eval` と同じく 400（`code` は `timeout`・`crashed`）。backend は、どの 400 も想定しない応答として 503 にする（「4.」のファイルの取得）

#### LLM 用の説明（`GET /guide`）

forma-runner の起動時に `forma spec` の出力を読み、下の注意（forma-runner の `app/guide_notes.md` に置く）を後ろに付けて返す。Forma の版を上げたら、注意も見直す。

注意の内容（日本語。試しの結果から）：

- 台本だけを出力する（説明の文や、``` で囲むことをしない）
- 単位はメートル、Z が上。寸法はメートルに直して書く（例：8cm は `0.08`）
- 材質の名前は `"..."` で囲む（例：`mat("wood", color=(0.6, 0.4, 0.25))`）
- 複数行に分けるときは、`|` を行の先頭に置く（行の終わりに置かない）
- `#` から行の終わりまではコメント
- 最後に代入した部品が出力される。部品をつなぐときは `add` でまとめ、つなぎ目は少し（0.5mm ほど）重ねる。離れていてもエラーにならない
- くり抜き（`cut`）を何度も重ねると、計算が終わらないことがある（10 秒で打ち切られる）。同じ穴を並べるときは `cut(cyl(r, h), at=[(x1, y1, 0), ...])` のように 1 回にまとめる。くり抜く形は、くり抜かれる形より少し長くする
- `load`・`import` は使えない
- エラーを貼られたら、行番号を手がかりに直した台本の全体を出力する

#### イメージの作り方

- 2 段の Dockerfile。1 段目（`rust:1.83-alpine`）で Forma のソースを `git clone --depth 1 --branch v0.4.2` で取り、コミット `2d6fa78ad0f27eba6f03ef04ba0444c97ddd0a7c` であることを確かめてから、`cargo build --release -p forma-cli` でコマンドを作る。2 段目（image-embedder と同じ `python:3.12-slim-bookworm` + uv）に、できたコマンド（約 2MB。静的リンク）だけを写す
- Forma の公式の Dockerfile は使わない。そのままではビルドできないため（試しで確かめた）。違いは 2 つ：① `RUSTFLAGS` の `-C target-feature=+crt-static` を付けない（マクロの部品にもかかり、`cannot produce proc-macro ... does not support these crate types` で止まる。Alpine の Rust は付けなくても静的リンクする）、② `grammar/` もビルドに入れる（forma-lang が文法のファイルを `include_str!` で埋め込むため）。Forma の版を上げるときは、公式の Dockerfile が直っているかも確かめる
- Forma のコマンドは、root ではないユーザーで動かす。forma-runner のコンテナには、秘密の値（DB のパスワードなど）を渡さない

## 3. プロジェクトの利用（変更）

### プロジェクトの機能に `model3d` を追加

- `features` に `model3d` を加える（`{"chat": true, "image": false, "rag": true, "image_search": true, "model3d": true}`）。プロジェクトの作成・変更（`20_api_auth_user_project.md` の「5.」）の `features` でも受け付ける。省略したら今の値のまま（作成では `false`）
- 操作ログ（`admin.project.create`・`admin.project.update`）の `features` にも入る

## 4. 3D モデル

すべて `/api/projects/{project_id}/` の下に置く。

### 共通の確認（この順で行う）

| 順 | 確認 | 違うとき |
|---|---|---|
| 1 | ログインしている | 401 |
| 2 | プロジェクトのメンバーで、アーカイブされていない（管理者も同じ） | 404（「プロジェクトが見つかりません」） |
| 3 | プロジェクトで 3D モデルが有効 | 403（「この機能はこのプロジェクトでは使えません」）。無効にしたあとは、過去の 3D モデルも見られない |
| 4 | 3D モデルがこのプロジェクトの自分のもので、削除されていない（パスに ID があるとき） | 404（「3D モデルが見つかりません」）。ほかのユーザーのものも 404 |

- ID が 1〜bigint の最大値の外なら 422

### 3D モデルの情報

```json
{
  "id": 12,
  "title": "マグカップ",
  "script": "mug = cyl(0.04, 0.1, segs=32, z0=0)\n  | shell(0.004, open_top=true)",
  "size": [0.116, 0.08, 0.1],
  "vertex_count": 410,
  "face_count": 820,
  "components": 1,
  "watertight": true,
  "warnings": [],
  "glb_size": 89652,
  "elapsed_ms": 16,
  "forma_version": "0.4.2",
  "created_at": "2026-12-03T10:00:00Z"
}
```

| 項目 | 内容 |
|---|---|
| `title` | 名前（0〜100 文字。空なら画面で「（名前なし）」） |
| `size` | 外形の寸法（メートル。x・y・z） |
| `components` | つながっていない部品の数。2 以上なら画面で知らせる |
| `watertight` | すき間のない立体か（`--strict` で作るので、今は常に true。Forma の版が変わっても分かるように持つ） |
| `warnings` | Forma の注意（英文。細い面がある、など） |
| `glb_size` | GLB の大きさ（バイト） |

### API の一覧

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/model3d-items` | 自分の 3D モデルの一覧（新しい順。`id` の大きい順）。台本は含めない（下記） |
| POST | `/model3d-items` | 台本から 3D モデルを作って保存する。201。3D モデルの情報を返す |
| GET | `/model3d-items/{item_id}` | 3D モデルの情報（台本を含む） |
| PATCH | `/model3d-items/{item_id}` | 名前を変える（`{"title": "..."}`）。200。3D モデルの情報を返す |
| DELETE | `/model3d-items/{item_id}` | 削除する。204 |
| GET | `/model3d-items/{item_id}/preview` | プレビューの画像（`image/png`） |
| GET | `/model3d-items/{item_id}/glb` | GLB（`model/gltf-binary`） |
| GET | `/model3d-items/{item_id}/stl` | STL（`model/stl`。GLB から作る） |
| GET | `/model3d-guide` | LLM 用の説明（`text/plain; charset=utf-8`） |

- 一覧の項目は、3D モデルの情報から `script` を除いたもの（台本は長いことがあるため。画面は選んだときに 1 件の API で取る）
- 一覧はページ分けをしない（`20_api_auth_user_project.md` の「1.」）

### 作成：`POST /model3d-items`

```json
{ "title": "マグカップ", "script": "mug = cyl(0.04, 0.1, segs=32, z0=0)\n  | shell(0.004, open_top=true)" }
```

| 項目 | 決まり（違えば 422） |
|---|---|
| `title` | 0〜100 文字。省略したら空。前後の空白は取り除く。NUL 文字は 422 |
| `script` | 1〜20,000 文字。空白だけは 422。NUL 文字は 422 |

- forma-runner の `POST /eval` を呼ぶ。成功したら、3D モデルを保存して 201 で返す。失敗したら保存しない
- forma-runner の 400 は、400 にして下の文にする（`{"detail": "..."}`）。画面は `detail` をそのまま出す

| forma-runner の `code` | 400 のメッセージ |
|---|---|
| `script_error` | 台本にエラーがあります：（Forma のエラーの文） |
| `load_not_allowed` | load・import は使えません（ファイルの読み込みはできません） |
| `timeout` | 計算が 10 秒以内に終わりませんでした。くり抜き（cut）の数を減らすなど、台本を軽くしてください |
| `too_large` | できた 3D モデルが大きすぎます（10MB まで）。分割数（segs）や細分化（subsurf）を減らしてください |
| `crashed` | 3D モデルを作れませんでした（計算が異常終了しました。メモリの上限を超えた可能性があります） |

- 秒数・大きさの数字は、設定値から作る（`FORMA_TIME_LIMIT_SEC` などを backend にも渡す。`08_backend_additions.md` の「6.」）
- forma-runner に接続できない・タイムアウト・想定しない応答（5xx、形の違う応答、base64 として読めない）は 503（「3D モデルを作るサービスに接続できません」）。backend のログに出す（image-embedder と同じ扱い）
- 確認の順番：共通の確認 → 422 → forma-runner（400・503）
- 作るのにかかった時間（`elapsed_ms`）は forma-runner の値（Forma の計算の時間）を保存する

### 名前の変更：`PATCH /model3d-items/{item_id}`

- `{"title": "..."}`（決まりは作成と同じ。必須）。台本は変えられない（変えたいときは、台本を入力欄に写して作り直す）

### 削除：`DELETE /model3d-items/{item_id}`

- 行に削除した日時（`deleted_at`）を入れるだけで、データは残す（生成画像と同じ。`40_auth_permission.md` の「6.」）。削除したものは、どの API からも 404

### ファイルの取得：`.../preview`・`.../glb`・`.../stl`

- 共通の確認のあと、本文を返す
- `preview`・`glb`：`Cache-Control: private, max-age=86400`（変わらないため。生成画像と同じ）
- `stl`：forma-runner の `POST /convert` で作って返す。`Cache-Control` は同じ。forma-runner に接続できないときは 503（上と同じ文）。GLB が読めない（`invalid_glb`）ときも 503 にしてログに出す（保存した GLB なので、起きないはず）
- `Content-Disposition` は付けない。ダウンロードの名前は画面の `<a download="...">` で決める（`18_screen_model3d.md`）

### LLM 用の説明：`GET /model3d-guide`

- 共通の確認の 1〜3 のあと、forma-runner の `GET /guide` を返す。接続できないときは 503（上と同じ文）
- backend は中身を覚えておかない（forma-runner が起動時に作っているため、毎回取っても軽い）

### 既知の制限（`refactor/9` で記録。直さない）

- 作成で forma-runner を待つ間（最大 60 秒）に、プロジェクトのアーカイブ・3D モデルの無効化・メンバーからの除外があっても、待ったあとに確かめ直さず保存する（201 と操作ログ）。保存したものは、そのあと共通の確認でどの API からも見えない（画像検索が待ったあとに確かめ直すのも、ライブラリが使えるかだけ）
- 名前の変更と削除が同時に来ると、削除済みになった行の名前を変えて 200 と操作ログ（`model3d.item.update`）を残すことがある（チャットの会話の名前の変更と同じ作り）。名前を変えた 3D モデルは削除済みなので、利用者からは見えない
- forma-runner が返す数値（頂点・面・部品の数、時間、GLB の大きさ）は、DB の int の上限（2^31-1）を確かめていない。GLB は 10MB まで、計算は 10 秒で打ち切るため、実際には超えない

## 5. エラーのメッセージ（追加）

| 場面 | ステータス | メッセージ |
|---|---|---|
| 3D モデルが無効なプロジェクト | 403 | この機能はこのプロジェクトでは使えません |
| 3D モデルがない（ほかのユーザーのもの・削除したものも） | 404 | 3D モデルが見つかりません |
| 台本のエラーなど | 400 | 「4.」の作成の表 |
| forma-runner に接続できない・想定しない応答 | 503 | 3D モデルを作るサービスに接続できません |

## 6. 操作ログ（追加）

`24_api_usage_audit.md` の「4.」の表に足す。

| action | 操作 | project_id | target | detail |
|---|---|---|---|---|
| `model3d.item.create` | 3D モデルの作成 | 対象 | model3d_item | `{"glb_size"}` |
| `model3d.item.update` | 3D モデルの名前の変更 | 対象 | model3d_item | `{}`（名前は入れない） |
| `model3d.item.delete` | 3D モデルの削除 | 対象 | model3d_item | `{}` |

- 作成は、保存できたときだけ記録する（台本のエラー・503 は記録しない）
- 名前と台本の中身は入れない。本人だけが見られるデータのため（チャットの会話のタイトルを入れないのと同じ。`40_auth_permission.md` の Q5）
- `target_type` に `model3d_item` を足す（`34_data_usage_audit.md`）。操作ログの画面の「対象」の表示（`15_screen_usage_audit.md`）にも足す
- ファイルの取得と LLM 用の説明の取得は記録しない（見るだけの操作のため）

## 7. レスポンス・リクエストの型の名前（Pydantic）

| API | リクエスト | レスポンス |
|---|---|---|
| `GET /api/projects/{id}` | ー | `ProjectResponse`（`features` に `model3d` を追加） |
| `GET .../model3d-items` | ー | `list[Model3dItemSummary]` |
| `POST .../model3d-items` | `Model3dItemCreateRequest` | `Model3dItem` |
| `GET .../model3d-items/{id}` | ー | `Model3dItem` |
| `PATCH .../model3d-items/{id}` | `Model3dItemUpdateRequest` | `Model3dItem` |
| `GET .../model3d-items/{id}/preview`・`glb`・`stl` | ー | `image/png`・`model/gltf-binary`・`model/stl`（OpenAPI には `responses` の 200 に書く） |
| `GET .../model3d-guide` | ー | `text/plain` |

## 8. 実装の置き場所とテスト

- forma-runner の呼び出しは `app/services/forma_runner.py` の `FormaRunnerClient`（`ImageEmbedderClient` と同じ形）。`AsyncClient` は lifespan で 1 つ作る。API から呼ぶときの 503 への変換は `app/api/forma_runner.py`
- 3D モデルの保存・一覧は `app/services/model3d_items.py`、API は `app/api/routes/model3d.py`
- ファイルの返し方（`Cache-Control`、OpenAPI の content）：`app/api/file_responses.py` に置き、生成画像・ライブラリの画像の API と共通に使う（`refactor/9` で決めた）。`Cache-Control` の値（`private, max-age=86400`）は `IMMUTABLE_FILE_CACHE_CONTROL` として生成画像と 1 つにまとめた。OpenAPI の content は `binary_content`（ライブラリの画像の `app/api/library_images.py` から移した）を使う。ライブラリの画像の `Cache-Control`（`max-age=3600`）は値が違うため、`library_images.py` に残す
- 削除の API は、台本を読まない依存関係（`get_my_item_without_script`）で 3D モデルを確かめる（台本を使わないため。`refactor/9`）
- frontend の API の型（`types.gen.ts`）は、画面のブランチ（`feature/9-model3d-screen`）で作り直す。`features` に `model3d` が必須で加わり、左のメニューのアイコン・操作ログの表示名など画面の決めごとが要るため（`feature/9-model3d-api` で決めた）
- テストでは forma-runner を偽物に差し替える（`tests/fake_forma_runner.py`）。偽物は、決まったバイト列を GLB・PNG として返す・各 `code` の 400・接続できない・想定しない応答、を選べるようにする
- `FormaRunnerClient` 自体のテストは、httpx2 の `MockTransport` で確かめる
- forma-runner のコード（`forma-runner/`）にも pytest のテストを置く。テストは forma-runner のコンテナの中で、本物の Forma のコマンドを動かす：手本の台本で GLB・PNG・数値ができる、台本のエラーの `message`、`load`・`import` の拒否、時間切れ（短い上限にして、くり抜きを重ねた台本で確かめる）、出力の上限（小さい上限で確かめる）、STL への変換、`/guide` に注意が付くこと
- 本物は手動の動作確認でも使う（作業の「④ 検証」）：画面から台本を貼って 3D モデルを作る、エラーの表示、時間切れ、3D 表示、ダウンロード
