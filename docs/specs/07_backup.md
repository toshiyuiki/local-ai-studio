# 07. バックアップと復元

> ステータス：決定（2026-11-21。2026-11-25 にフェーズ7の image-embedder のモデルを、2026-12-06 にフェーズ11の voice のモデルを追加）

フェーズ6（社内展開）で作る、バックアップと復元の仕様。スクリプトは `scripts/backup.ps1`・`scripts/restore.ps1`。
運用手順書（`docs/operations.md`）からは、この仕様書を参照する。日々の手順（タスク スケジューラへの登録、PC の外への写し方）は運用手順書に書く。

## 1. 決定事項（`feature/6-backup`、2026-11-21）

| 項目 | 決定 | 理由 |
|---|---|---|
| 対象 | 毎回：DB（`studio`）と `.env`。`-IncludeModels` を付けたときだけ、Ollama・ComfyUI・image-embedder（フェーズ7）・voice（フェーズ11）のモデルのファイルも写す | DB は約 10MB で、生成画像（bytea）も含めて業務データがすべて入っている。モデルは合わせて約 12GB（フェーズ10で効果音のモデル 約 5.7GB、フェーズ11でボイスのモデル 約 1.8GB が加わった。それまでは約 4.3GB）あり、`scripts/setup-models.ps1` でダウンロードし直せる |
| 対象にしないもの | テスト用 DB（`studio_test`）、`data/comfyui/output`・`input`（ComfyUI の画面で試した画像だけで、アプリは使わない。`23_api_image.md` の「1.」）、Docker のイメージ（ビルドし直せる） | 失っても困らない、または作り直せるため |
| 取る時機 | スクリプトには自動で取る仕組みを入れない（手で実行するか、Windows のタスク スケジューラから実行する）。運用では「1-2.」のとおり、毎日タスク スケジューラで取る | スクリプトを単純にするため。いつ取るかは運用で決める |
| 保存先・世代 | プロジェクトの `backups/`（Git に含めない）に、日時の名前のフォルダで保存する。古いものから消して 7 世代を残す。保存先と数は引数で変えられる | 同じ PC で手軽に戻せるようにするため。PC の外へ写すのは運用で行う（「1-2.」） |
| DB の取り方 | `pg_dump` のカスタム形式（`-Fc`）。コンテナの中でファイルに書き、`docker compose cp` でホストへ写す | カスタム形式は圧縮され、`pg_restore` で戻せる。PowerShell 5.1 は外部コマンドの出力をパイプで受けると文字列として扱い、バイナリが壊れるため、標準出力では受け取らない |
| モデルの取り方 | ComfyUI はホストのフォルダ（`data/comfyui/models`）をそのまま写す。Ollama は ollama のコンテナの中で `/root/.ollama/models` を tar（圧縮なし）にまとめ、`docker compose cp` で写す。image-embedder（フェーズ7）は、その場限りのコンテナ（`docker compose run --rm --no-deps`）で `/models/hub`（`data/image-embedder/hf/hub`）をバックアップのフォルダへ直接 tar にする（image-embedder はモデルがないと起動に失敗するため、動いているコンテナを当てにしない。レビューの指摘） | 追加のイメージ（alpine など）を使わずに済む。Ollama の目録（`manifests-v2`）はシンボリックリンクで、Windows では管理者の権限がないと作れず、フォルダのまま写すと失敗するため（実装のときに分かった）。Hugging Face のキャッシュ（image-embedder のモデル）も `snapshots` がシンボリックリンクのため。モデルのファイルは圧縮しても小さくならない |
| 復元のしかた | DB を消して作り直し、`pg_restore` で戻す。復元先の DB の名前を引数で変えられ、開発用のデータを壊さずに試せる | 消してから戻すと、復元先に余計なデータが残らない |
| `.env` の復元 | スクリプトでは戻さない。PC を作り直したときなどに、手で写す | `.env` を上書きすると DB のパスワードなどが変わり、起動できなくなるおそれがあるため |
| 仕様書の置き場所 | この仕様書（`07_backup.md`）。運用手順書から参照する | 全体の仕組みに関わる決まりのため（00〜09 は全体の仕様） |

## 1-2. 運用の決定事項（`feature/6-ops-manual`、2026-11-21）

手順は `docs/operations.md` の「8.」「10.」。

| 項目 | 決定 | 理由 |
|---|---|---|
| DB と `.env` | 毎日、タスク スケジューラで `backup.ps1` を実行する（`backups/` に 7 世代） | 業務データは DB だけにあり、小さく数秒で取れるため |
| モデルを含むバックアップ | モデルの追加・削除の前後に、手で `backup.ps1 -IncludeModels -Destination backups\models -Keep 3` を実行する | 約 12GB と大きく、変わるのはモデルを足し引きしたときだけのため。`backups/` に取ると毎日の分に押し出されて約 1 週間で消えるので、別のフォルダに取る（世代の整理は保存先の直下の日時の名前のフォルダだけを見るので、`backups/models` は毎日の分では消えない） |
| PC の外へ写す | 週に 1 回、`backups/` の最新のフォルダを外付けディスクや社内のファイルサーバーへ手で写す。モデルを含むものは、モデルを変えたときに写す | PC の故障に備えるため。中に `.env` とパスワードのハッシュがあるので、写し先は運用の担当者だけが読めるようにする |
| 復元の前のバックアップ | `backup.ps1 -Keep 8` で取る | 7 世代がそろっているとき、`-Keep` なしでは、いちばん古いもの（戻したいもの）が消えるため |
| 復元できるかの確認 | 月に 1 回、別の DB に戻して行数を見る | |

## 2. バックアップの中身

`backups/<日時>/`（日時は `yyyyMMdd-HHmmss`。例：`backups/20261121-153000/`）に、次のファイルを作る。

| ファイル・フォルダ | 内容 | いつ作るか |
|---|---|---|
| `studio.dump` | DB の `pg_dump`（カスタム形式）。ファイル名は `<POSTGRES_DB の値>.dump` | 毎回 |
| `.env` | `.env` の写し | 毎回（`.env` がないときは作らず、警告を出す） |
| `info.txt` | 取った日時、Git のコミット（`git rev-parse --short HEAD`。取れなければ「不明」）、DB のマイグレーションの版（`alembic_version`）、モデルを含むかどうか | 毎回 |
| `comfyui-models/` | `data/comfyui/models` の写し（`checkpoints/`・`loras/`） | `-IncludeModels` のとき |
| `ollama-models.tar` | Ollama のコンテナの `/root/.ollama/models` を tar にまとめたもの（シンボリックリンクを含む） | `-IncludeModels` のとき |
| `image-embedder-models.tar` | `data/image-embedder/hf/hub`（Hugging Face のキャッシュ）を tar にまとめたもの（シンボリックリンクを含む。フェーズ7） | `-IncludeModels` のとき |
| `voice-models/` | `data/voice` の写し（`bert/`・`voices/`。フェーズ11。「7.」） | `-IncludeModels` のとき |

- `backups/` には `.env`（DB のパスワード）とパスワードのハッシュが入るため、Git に含めず（`.gitignore` に足す）、PC の外へ写すときは扱いに注意する

## 3. `scripts/backup.ps1`

使い方（プロジェクトのルートで。`-Destination` の相対パスは、実行したときのフォルダから解決する）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -IncludeModels
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -Destination D:\studio-backups -Keep 14
```

| 引数 | 内容 | 既定値 |
|---|---|---|
| `-Destination` | 保存先のフォルダ | プロジェクトの `backups` |
| `-Keep` | 残す世代の数（1 以上） | 7 |
| `-IncludeModels` | モデルのファイルも写す | 付けない |

処理の順番：

1. db のコンテナが動いていることを確かめる（`docker compose ps --status running -q db`）。動いていなければ止める。`-IncludeModels` のときは ollama のコンテナも確かめる（image-embedder は動いていなくてよい）
2. `<保存先>/<日時>.part/` を作る（途中で失敗したものを完全なバックアップと見分けるため）。同じ日時のフォルダがすでにあれば止める
3. db のコンテナの中で `pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/<名前>.dump` を実行し、`docker compose cp` でフォルダへ写し、コンテナの中のファイルを消す。ユーザー名と DB 名はコンテナの環境変数を使う（`.env` を読み取らない）
4. `.env` を写す
5. `-IncludeModels` のとき、`data/comfyui/models` を `comfyui-models/` へ写す（フォルダがなければ警告を出し、空の `comfyui-models/` を作る）。ollama のコンテナの中で `tar -cf /tmp/ollama-models.tar -C /root/.ollama models` を実行し、`ollama-models.tar` へ写して、コンテナの中のファイルを消す（`id_ed25519` などの鍵は写さない。Ollama が起動時に作り直す）。`data/image-embedder/hf/hub` があれば、`docker compose run --rm --no-deps -T -v "<作業用のフォルダ>:/backup" image-embedder tar -cf /backup/image-embedder-models.tar -C /models hub` で tar にする（なければ警告を出して写さない）。`data/voice` を `voice-models/` へ写す（フェーズ11。フォルダがなければ警告を出し、空の `voice-models/` を作る。「7.」）
6. `info.txt` を書く
7. フォルダの名前から `.part` を外す
8. 作ったフォルダのパスと大きさを表示する
9. 保存先の中で、名前が `yyyyMMdd-HHmmss` の形のフォルダを新しい順に並べ、今回のものと合わせて `-Keep` を超える古いものを消す。今回作ったフォルダ（PC の時計がずれて、未来の日時のフォルダがあっても）・形の違うフォルダ・`.part` のフォルダ・ファイルは消さない。消せなかったときは、バックアップは完成しているので警告を出すだけにする（終了コード 0）

- 1.〜8. のどこかで失敗したら、エラーを表示して止める（終了コード 1）。`.part` のフォルダは調べられるよう残し、表示で知らせる。古い世代は消さない
- アプリを止めずに取れる（`pg_dump` は始めた時点の一貫した状態を書き出す）。モデルを写している間は、モデルの追加・削除をしない

## 4. `scripts/restore.ps1`

使い方（`-BackupPath` の相対パスは、実行したときのフォルダから解決する）：

```powershell
# 開発用の DB を、バックアップの内容に戻す（確認を求める）
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000

# 別の DB に戻して中身を確かめる（開発用のデータは変えない）
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000 -Database studio_restore_check

# モデルのファイルも戻す
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000 -IncludeModels
```

| 引数 | 内容 | 既定値 |
|---|---|---|
| `-BackupPath` | 戻すバックアップのフォルダ（必須） | ー |
| `-Database` | 復元先の DB の名前（英小文字・数字・`_` だけ） | db のコンテナの `POSTGRES_DB`（開発用の DB） |
| `-IncludeModels` | モデルのファイルも戻す | 付けない |
| `-Force` | 確認を求めない | 付けない |

処理の順番：

1. フォルダに `.dump` のファイルが1つだけあることを確かめる。`-IncludeModels` のときは `comfyui-models/`・`ollama-models.tar` があることも確かめる。db のコンテナ（`-IncludeModels` のときは ollama のコンテナも）が動いていることを確かめる（image-embedder は動いていなくてよい）。`-IncludeModels` で `image-embedder-models.tar` がないとき（フェーズ7より前に取ったバックアップ）は、警告を出して image-embedder のモデルは戻さない（ほかは戻す）。`voice-models/` がないとき（フェーズ11より前に取ったバックアップ）も同じく、警告を出して voice のモデルは戻さない（voice のコンテナは動いていなくてよい）
2. 復元先の DB の名前を確かめる。テスト用 DB（`<POSTGRES_DB>_test`）・`postgres`・`template0`・`template1` には戻さない
3. `-Force` がなければ、「`<DB>` の中身を消して、`<フォルダ>` の内容に戻します。よろしければ yes と入力してください」と表示し、`yes` 以外なら何もせずに止める（終了コード 0）
4. 復元先が開発用の DB（`POSTGRES_DB`）で、backend が動いているときは、backend を止める（`docker compose stop backend`。DB の接続と裏の作業者を止めるため）。最初から止まっていたときは、止めることも、9. で起動することもしない
5. ダンプのファイルを db のコンテナへ `docker compose cp` で写す
6. `dropdb --if-exists --force <DB>` → `createdb <DB>` → `pg_restore --exit-on-error --no-owner -d <DB> <ファイル>` を実行し、コンテナの中のファイルを消す（拡張機能 `vector` もダンプから作られる）
7. 主なテーブルの行数（`users`・`projects`・`conversations`・`messages`・`knowledge_bases`・`documents`・`document_chunks`・`image_generations`・`generated_images`・`audit_logs`）を表示する（確かめるため）
8. `-IncludeModels` のとき、`comfyui-models/` を `data/comfyui/models` へ写す（同じ名前のファイルは上書き。バックアップにないファイルは消さない）。`ollama-models.tar` を ollama のコンテナの `/tmp` へ写して `/root/.ollama` に展開し、コンテナの中のファイルを消して、ollama を起動し直す（`docker compose restart ollama`）。`image-embedder-models.tar` があれば、`docker compose run --rm --no-deps -T -v "<バックアップのフォルダ>:/backup:ro" image-embedder tar -xf /backup/image-embedder-models.tar -C /models` で展開し、`docker compose up -d --no-deps --force-recreate image-embedder` で、コンテナを作り直して起動し直す（モデルを読み込み直すため。モデルがなく起動に失敗していた PC でも戻せる。動いていても止まっていても、モデルの読み込みは 1 回）。`voice-models/` があれば `data/voice` へ写し（上書き・消さない）、`docker compose restart voice` で起動し直す（止まっていたときも起動する。コンテナがないときは何もしない。「7.」）
9. 4. で backend を止めたときは、起動する（`docker compose start backend`）。起動時にマイグレーションが適用されるので、古い版のバックアップでも今のコードに合う形になる。逆に、今のコードより新しい版のバックアップ（今のコードが知らないマイグレーション）を戻すと backend は起動に失敗するので、`info.txt` のコミットのコードに合わせる。スクリプトは起動の命令を出すだけで、起動できたかは `docker compose logs backend` で確かめる

- 失敗したら、エラーを表示して止める（終了コード 1）。4. で backend を止めていたら、失敗しても起動し直す
- **開発用の DB に戻す前に、`backup.ps1` で今の状態を取っておく**。`dropdb` のあとで `pg_restore` が失敗すると、DB は空か途中まで戻った状態になり、元に戻すには別のバックアップが要るため
- 復元すると、バックアップを取ったあとの変更（会話・生成・操作ログ・ログイン中のセッション）はなくなる。バックアップの時点のセッションは残るので、その時点でログインしていた人はそのまま使えることがある
- 途中だった生成・埋め込みは、backend の起動時の処理で扱われる（生成は「生成が中断されました」の `error`、文書は `pending` に戻ってやり直す。`23_api_image.md` の「4.」、`22_api_rag.md` の「4.」）
- 試すために作った DB（`studio_restore_check` など）は、確かめたら `docker compose exec db dropdb -U studio studio_restore_check` で消す

## 5. 確かめ方

スクリプトには自動のテストを書かない（PowerShell のテストの仕組みを入れるほどの量ではないため）。代わりに、この作業で次の手順を実際に試し、結果を「6.」に書く。

1. `backup.ps1` を実行し、フォルダとファイルができることを確かめる。`-Keep` を小さくして、古い世代が消えることを確かめる
2. `restore.ps1 -Database studio_restore_check` で別の DB に戻し、表示された行数が開発用の DB と同じことを確かめる
3. 戻した DB につないだ backend を、開発用とは別のコンテナ（`docker run`、別のポート）で起動し、API でログインして、会話・ナレッジ・生成画像（画像の取得を含む）・操作ログが見られることを確かめる
4. `-IncludeModels` で取ったバックアップのモデルのファイルの大きさが、元と同じことを確かめる
5. 開発用の DB への復元（`-Database` なし）を、バックアップを取った直後に実行し、backend が起動し直してログインできることを確かめる（中身は同じなので、開発用のデータは変わらない）

## 6. 試した結果

2026-11-21 に、開発用の PC（Windows 11、PowerShell 5.1、Docker Compose v2.23.3）で試した。

| 手順 | 結果 |
|---|---|
| 1. バックアップ | DB と `.env` だけで約 1.7MB、数秒で終わった。`info.txt` に日時・コミット・マイグレーションの版（`f6b3d9a2c418`）が入った。`-Keep 2` で続けて取ると、古いものから消えて 2 つが残り、日時の形でないフォルダ（`memo`）は消えなかった |
| 2. 別の DB への復元 | `studio_restore_check` に戻し、主なテーブルの行数と生成画像のバイト数の合計が `studio` と同じだった |
| 3. 戻した DB での API | 戻した DB につないだ backend（`docker run`、ポート 18000）で、ログイン、会話・RAG の会話・ナレッジ・生成の一覧、生成画像の取得（元と同じ 609,126 バイトの PNG）、操作ログが見られた。`document_chunks` のベクトルは 768 次元のまま戻っていた |
| 4. モデルを含むバックアップ | 約 3.4GB、約 28 秒。ComfyUI のモデル 2 つのバイト数が元と同じで、tar の中身の合計（1,252,167,489 バイト）が元の `/root/.ollama/models` と合った。最初はフォルダのまま写して、シンボリックリンクを作れずに失敗したため、tar にまとめる形に変えた |
| 5. 開発用の DB への復元（モデルも） | backend が止まり、DB とモデルが戻って、backend と ollama が起動し直した。ログイン、生成画像の取得、`ollama list`（3 つのモデル）、`qwen2.5:0.5b` の応答、`granite-embedding:278m` の埋め込みができた |
| 失敗のとき | テスト用 DB（`studio_test`）の指定、ないフォルダ、モデルを含まないバックアップへの `-IncludeModels`、使えない DB の名前は、メッセージを出して終了コード 1 で止まった。確認で `yes` 以外を入れると、何もせずに止まった |
| レビューの指摘への対応のあと | `docs` フォルダから `..\scripts\backup.ps1` を実行して、既定の保存先がプロジェクトの `backups`、`-Destination ..\backups_tmp`・`-BackupPath ..\backups_tmp\<日時>` が実行したフォルダから解決された。`-Keep 1` で、未来の日時のフォルダ（`29991231-000000`）があっても今回のものが残り、未来のものが消えた。backend を止めた状態で開発用の DB に戻すと、backend は止めたままだった |

### フェーズ7（image-embedder のモデル）の追加で試した結果

2026-11-25 に、`feature/7-image-embedder` で試した。

| 手順 | 結果 |
|---|---|
| モデルを含むバックアップ | 約 4.3GB。`image-embedder-models.tar` は 955,289,600 バイト |
| 別の DB への復元（モデルも） | `-Database studio_restore_check -IncludeModels -Force` で、DB の行数が表示され、ComfyUI・Ollama・image-embedder のモデルが戻り、ollama と image-embedder が起動し直した |
| モデルがない PC での復元 | image-embedder を止めて `data/image-embedder/hf` を別の名前にし、起動に失敗し続ける状態（`Restarting`）にしてから戻した。モデルが戻り、image-embedder が起動して `/health` が `ok` になった（レビューの指摘で、動いているコンテナを使わない形に直したあとに試した） |
| 古いバックアップ（`image-embedder-models.tar` なし）の復元 | `-IncludeModels` で、警告を出して image-embedder のモデルを飛ばし、ほかは戻って終了コード 0 だった |

2026-11-28 に、`feature/8-restore-embedder` で試した（前は `up -d` のあとに `restart` していて、止まっていたときにモデルの読み込みが 2 回になっていたのを、`up -d --force-recreate` の 1 回にした）。

| 手順 | 結果 |
|---|---|
| モデルを含むバックアップ | `backups\models\20261128-125317`（約 4.3GB） |
| image-embedder を止めてから、別の DB への復元（モデルも） | `-Database studio_restore_check -IncludeModels -Force` で約 160 秒。DB の行数が表示され、モデルが戻り、image-embedder のコンテナが作り直されて起動した。ログの「モデルを読み込みます」は 1 回（前の手順では、止まっていたときに 2 回だった）。`/health` が `ok`、backend からも `ok`。確かめたあと `studio_restore_check` は消した |
| image-embedder が動いているときの `up -d --no-deps --force-recreate image-embedder` | コンテナが作り直され、「モデルを読み込みます」は 1 回、`/health` が `ok` |

- モデルがなく起動に失敗し続けている（`Restarting`）PC での復元は、この形では試していない。`--force-recreate` はそのコンテナも止めて作り直すので、上の 2026-11-25 の結果と同じく戻せる見込み（`feature/8-restore-embedder` のレビュー）

## 7. フェーズ11（ボイス）での追加（`feature/11-voice-operations` で実装）

> ステータス：実装済み（`feature/11-voice-operations`、2026-12-06）

- `-IncludeModels` のとき、`data/voice`（BERT と声。`01_architecture.md` の「3.」）を `voice-models/` へ写す（ComfyUI のモデルと同じく、ホストのフォルダをそのまま写す。シンボリックリンクはない）。フォルダがなければ警告を出し、空の `voice-models/` を作る
- 復元：`-IncludeModels` で `voice-models/` があれば、`data/voice` へ写し（同じ名前のファイルは上書き。バックアップにないファイルは消さない）、`docker compose restart voice` で起動し直す。`voice-models/` がないとき（フェーズ11より前に取ったバックアップ）は、警告を出してボイスのモデルは戻さない（ほかは戻す）
- voice のコンテナは動いていなくてよい（ホストのフォルダを写すだけのため）
- モデルを含むバックアップは約 1.8GB 大きくなる（約 10GB から約 12GB）。`docs/operations.md` の大きさの記述も直す

### 試した結果（2026-12-06、`feature/11-voice-operations`）

| 手順 | 結果 |
|---|---|
| モデルを含むバックアップ（保存先は作業用のフォルダ） | 約 11.5GB、数分。`voice-models/` のファイル（11 個、約 1.8GB）の名前と大きさが `data/voice` と同じだった |
| 別の DB への復元（モデルも） | `-Database studio_restore_check -IncludeModels -Force` で終了コード 0。先に `data/voice` から声の `config.json` を 1 つ消し、バックアップにないファイルを 1 つ置いておいた。消したファイルは元と同じ中身で戻り、置いたファイルは残った。voice が起動し直し、`/voices` が声 2 つを返した |
| 古いバックアップ（`voice-models/` なし）の復元 | `voice-models/` を別の名前にして `-IncludeModels` で戻すと、警告を出して voice のモデルを飛ばし、ほかは戻って終了コード 0 だった |

- 試したあと、`studio_restore_check` と作業用のバックアップは消した
