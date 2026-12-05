# 運用手順書

> 2026-11-21 作成（フェーズ6）。仕組みの決まりは `docs/specs/` の仕様書を参照する。

ローカルAIスタジオを動かし、管理するための手順。読み手は、運用を担当する管理者。PowerShell でコマンドを写して実行できれば足りるように書く。

## 目次

1. [はじめに](#1-はじめに)
2. [起動・停止](#2-起動停止)
3. [最初の管理者とパスワード](#3-最初の管理者とパスワード)
4. [ユーザー・プロジェクト・メンバーの管理](#4-ユーザープロジェクトメンバーの管理)
5. [モデル・LoRA の追加と、プロジェクトへの許可](#5-モデルlora-の追加とプロジェクトへの許可)
6. [ナレッジ・画像ライブラリの登録](#6-ナレッジ画像ライブラリの登録)
7. [利用状況・操作ログの見かた](#7-利用状況操作ログの見かた)
8. [バックアップと復元](#8-バックアップと復元)
9. [障害時の対応](#9-障害時の対応)
10. [運用ルール](#10-運用ルール)

---

## 1. はじめに

### 構成

1 台の Windows PC の上で、Docker Desktop が 7 つのコンテナ（アプリを動かす箱）を動かす。GPU は使わず CPU だけで動くため、応答や画像の生成には時間がかかる（画像は 1 枚 30 秒〜1 分ほど）。

| コンテナ | 役割 | アドレス |
|---|---|---|
| frontend | 画面 | http://localhost:5173 （利用者はここを開く） |
| backend | アプリの本体（ログイン、権限、各機能） | http://localhost:8000 |
| db | データベース（ユーザー・会話・画像・操作ログなど、すべての業務データ） | ー |
| ollama | LLM（チャット・RAG）と埋め込み | ー |
| comfyui | 画像生成・効果音 | http://localhost:8188 （確認用） |
| image-embedder | 画像検索（画像の特徴とサムネイルを作る） | http://localhost:8100/health （確認用） |
| forma-runner | 3D モデル（台本を Forma で計算し、GLB・プレビューを作る） | http://localhost:8180/health （確認用） |

### データの置き場所

| データ | 場所 | バックアップ |
|---|---|---|
| 業務データ（DB） | Docker のボリューム `db-data` | 毎回取る |
| 設定（パスワードなど） | プロジェクトのフォルダの `.env` | 毎回取る |
| Ollama のモデル | Docker のボリューム `ollama-data` | `-IncludeModels` のとき |
| 画像生成モデル・LoRA | `data\comfyui\models\checkpoints`・`loras` | `-IncludeModels` のとき |
| 効果音のモデル（Stable Audio Open・T5） | `data\comfyui\models\checkpoints`・`text_encoders` | `-IncludeModels` のとき |
| 画像検索のモデル（CLIP・DINOv2） | `data\image-embedder\hf` | `-IncludeModels` のとき |
| バックアップ | `backups\` | ー |

### コマンドの実行のしかた

この手順書のコマンドは、すべて **PowerShell で、プロジェクトのフォルダ（`docker-compose.yml` があるフォルダ）に移ってから** 実行する。

```powershell
cd <プロジェクトのフォルダ>   # プロジェクトのフォルダ（置いた場所に合わせる）
```

### 管理画面

管理者でログインし、画面の右上のユーザーメニューの「管理画面」を選ぶ（一般ユーザーには出ない）。管理画面では、左の管理のメニューで次の画面を切り替える。

| メニュー | アドレス | 内容 |
|---|---|---|
| システムの状態 | `/admin` | backend と DB が動いているか |
| ユーザー | `/admin/users` | ユーザーの追加・変更・無効化、パスワードの再設定 |
| プロジェクト | `/admin/projects` | プロジェクトの追加・変更・アーカイブ、メンバー、利用できる機能・モデル・ナレッジ |
| LLM | `/admin/llm-models` | Ollama にある LLM の一覧 |
| 画像生成モデル | `/admin/image-models` | ComfyUI にある画像生成モデル・LoRA の一覧 |
| ナレッジ | `/admin/knowledge-bases` | ナレッジの追加、文書の登録 |
| 利用状況 | `/admin/usage` | 送信数・トークン数・画像の生成数 |
| 操作ログ | `/admin/audit-logs` | 誰がいつ何をしたか |

---

## 2. 起動・停止

### 起動する

1. Docker Desktop を起動する（タスクバーのクジラのアイコンが動いていなければ、スタートメニューから開く）
2. コンテナを起動する

   ```powershell
   docker compose up -d
   ```

3. 状態を確かめる。6 つすべての `STATUS` が `Up` になっていればよい（db・ollama は `(healthy)` も付く）

   ```powershell
   docker compose ps
   ```

4. ブラウザで http://localhost:5173 を開き、ログインできることを確かめる

- コンテナは「自動で起動し直す」設定（`restart: unless-stopped`）のため、PC を起動し直しても、Docker Desktop が起動すれば、止める前に動いていたコンテナは自動で起動する。Docker Desktop の設定の「Start Docker Desktop when you sign in to your computer」を有効にしておくと、Windows にサインインしたときに自動で起動する
- backend は起動のたびに DB の形（マイグレーション）を今のコードに合わせる。起動してから画面が使えるまで、10 秒ほどかかることがある
- image-embedder は起動のたびに画像検索のモデルを読み込む。使えるようになるまで 30 秒ほどかかる（http://localhost:8100/health が `"status":"ok"` を返せば使える）

### 停止する

```powershell
docker compose stop
```

- データは残る。次は `docker compose up -d`（または `docker compose start`）で起動する
- `docker compose down` でも止められる（コンテナを消すが、データは残る）
- **`docker compose down -v` は使わない**。DB と Ollama のモデルが消える

### 1 つのコンテナだけを起動し直す

```powershell
docker compose restart backend    # backend・frontend・ollama・comfyui・image-embedder・forma-runner・db のどれか
```

### ほかの PC から使う

利用者の PC のブラウザで `http://<この PC の IP アドレス>:5173` を開く（IP アドレスは `ipconfig` の「IPv4 アドレス」）。

- **PC の名前（`http://mypc:5173` など）では開けない**（画面のサーバーが「Blocked request」を返す）。IP アドレスを使う
- Windows のファイアウォールで、ポート 5173 への接続を許可する必要がある場合がある（この手順は試していない）
- ポート 8000（backend）・8188（ComfyUI）・11434（Ollama）・8100（image-embedder）・8180（forma-runner）・5432（DB）も PC の外へ開いている（開発の確認のため）。ComfyUI・Ollama・image-embedder・forma-runner にはログインがないので、社内のネットワークの外からは届かないようにしておく（「10.」）

---

## 3. 最初の管理者とパスワード

### 最初の管理者

最初の管理者は、`.env` の `INITIAL_ADMIN_LOGIN_ID`・`INITIAL_ADMIN_PASSWORD` から、**ユーザーが 0 人のときだけ** backend の起動時に作られる。

1. 初めて起動する前に、`.env` の `INITIAL_ADMIN_PASSWORD` を推測されにくい値に変える
2. 起動したら、その値でログインする
3. 画面の右上のユーザーメニューの「パスワードの変更」で、パスワードを変える
4. `.env` の `INITIAL_ADMIN_PASSWORD=` の値を消してよい（2 回目以降の起動では使われない）

### パスワードを忘れたとき（一般ユーザー・ほかの管理者）

管理者が、管理画面の「ユーザー」→ 対象のユーザー →「パスワードの再設定」で新しいパスワードを入れ、本人に伝える。本人はログインしたあと「パスワードの変更」で自分のパスワードに変える。

- 再設定すると、そのユーザーがログイン中ならすぐにログアウトされる
- 自分自身のパスワードは「パスワードの再設定」では変えられない（「パスワードの変更」を使う）

### 管理者が誰もログインできなくなったとき

管理者が全員パスワードを忘れて管理画面に入れなくなったときは、次のコマンドで、指定したユーザーのパスワードを設定し直し、**管理者・有効** にする。そのユーザーのログイン中のセッションも消える。

1. 管理者だったユーザーのログイン ID を確かめる（`role` が `admin` の行）

   ```powershell
   docker compose exec db psql -U studio -d studio -c "SELECT login_id, role, is_active FROM users ORDER BY id"
   ```

   （`-U studio -d studio` は `.env` の `POSTGRES_USER`・`POSTGRES_DB` の値）

2. 下のコマンドの最後の行の `LOGIN_ID=` の後ろに 1. のログイン ID、`NEW_PASSWORD=` の後ろに新しいパスワードを入れて、まとめて貼り付けて実行する。パスワードは **英字と数字だけで 8〜128 文字** にする（記号を入れると PowerShell が書き換え、思っていたのと違うパスワードがエラーなしで設定されることがある）

```powershell
@'
import os
from sqlalchemy import text
from app.core.security import hash_password
from app.db.session import engine

login_id = os.environ["LOGIN_ID"]
password = os.environ["NEW_PASSWORD"]
if not 8 <= len(password) <= 128:
    raise SystemExit("password must be 8-128 characters")
with engine.begin() as conn:
    row = conn.execute(
        text("UPDATE users SET password_hash = :h, role = 'admin', is_active = true, updated_at = now() WHERE login_id = :l RETURNING id"),
        {"h": hash_password(password), "l": login_id},
    ).first()
    if row is None:
        raise SystemExit("user not found: " + login_id)
    conn.execute(text("DELETE FROM sessions WHERE user_id = :id"), {"id": row.id})
print("updated: " + login_id)
'@ | docker compose exec -T -e LOGIN_ID=admin -e NEW_PASSWORD=TempPass2026 backend python -
```

- `updated: admin` と出れば成功。`user not found: ...` はログイン ID の誤り
- **一般ユーザーのログイン ID を入れると、その人が管理者になる**。1. で確かめた管理者の ID を入れる
- パスワードはコマンドの履歴に残るので、ログインしたらすぐに「パスワードの変更」で変える
- この操作は操作ログに残らない。行ったら、日時と理由を記録しておく
- 最後の有効な管理者は、画面からは無効にも一般にもできない。そのため、このコマンドが要るのは、ほぼパスワードを忘れたときだけ

---

## 4. ユーザー・プロジェクト・メンバーの管理

利用の考え方（詳細は `docs/specs/40_auth_permission.md`）：

- 利用者はプロジェクトを選んでから機能を使う。使えるのは、**参加しているプロジェクトで、有効にした機能・許可したモデル・割り当てたナレッジだけ**
- 管理者も、AI 機能は参加しているプロジェクトでしか使えない。使うときは自分をメンバーに追加する
- ユーザーとプロジェクトは削除できない。ユーザーは「無効」、プロジェクトは「アーカイブ」にする（データは残り、戻せる）
- チャットの履歴・生成した画像・3D モデルは本人しか見られない（管理者も見られない）

### 利用者を追加する

1. 「ユーザー」→「ユーザーを追加」で、ログイン ID（英小文字・数字・`.`・`_`・`-` で 3〜32 文字）、表示名、初期パスワード（8 文字以上）、ロール（一般・管理者）を入れる
2. 「プロジェクト」→ 使わせるプロジェクト →「メンバー」の「メンバーを追加」で、そのユーザーを選ぶ
3. 本人に、画面のアドレス・ログイン ID・初期パスワードを伝え、最初のログインで「パスワードの変更」をしてもらう

### 利用者を外す

| したいこと | 操作 | 結果 |
|---|---|---|
| 1 つのプロジェクトだけ使えなくする | プロジェクトの「メンバー」で「外す」 | 本人からそのプロジェクトのデータが見えなくなる。もう一度追加すれば見える |
| まったく使えなくする（退職など） | 「ユーザー」→ 対象 → 状態を「無効」にして保存 | すぐにログアウトされ、ログインできなくなる。有効に戻せる |

- 自分自身のロール・状態は変えられない（管理者が 0 人になるのを防ぐため。ほかの管理者に頼む）

### プロジェクトを作る・設定する

1. 「プロジェクト」→「プロジェクトを追加」で、名称・説明・有効な機能（チャット・画像生成・RAG・画像検索・3D モデル・効果音）を入れる。作ると詳細の画面に移る
2. 詳細の画面で、次を設定し、区画ごとに「保存する」を押す
   - 基本の情報（名称・説明・有効な機能）
   - 利用できる LLM（チャット・RAG で使う）
   - 利用できるナレッジ（RAG で使う。「6.」）
   - 利用できる画像生成モデル・利用できる LoRA（画像生成で使う）
   - 利用できる画像ライブラリ（画像検索で使う。「6.」）
   - メンバーは「保存する」ではなく、「メンバーを追加」のダイアログの「追加する」と、行ごとの「外す」で、その場で変わる
3. 機能を使わなくなったら、詳細の画面の「アーカイブする」。メンバーは使えなくなるが、データは残り、「アーカイブを解除する」で戻せる

- 機能を有効にしても、LLM・モデルを 1 つも許可していなければ、メンバーは使えない（画面に案内が出る）
- 3D モデル・効果音は、許可するモデルがない。「有効な機能」で「3D モデル」「効果音」を選べば、メンバーはすぐに使える

### 3D モデルの使いかた（利用者に伝えること）

3D モデルは、**このアプリの外の LLM（ChatGPT・Claude など）に書いてもらった台本**を貼り付けて作る。アプリの中の LLM は台本を書かない（CPU の LLM では台本をうまく書けないため）。台本は Forma（3D の形を作る道具）の言葉で書く。

1. 左のメニューの「3D モデル」を開き、「LLM 用の説明をコピー」を押す。写した説明を外部の LLM に貼り、続けて作りたい形を伝える（例：「直径 8cm、高さ 10cm、取っ手の付いたマグカップの台本を書いて」）
2. LLM が書いた台本を「台本」の欄に貼り、名前を付けて「作る」を押す（数秒〜十数秒。1 本は最大 10 秒で打ち切る）
3. できると、3D 表示（マウスで回す・ずらす・寄せる）・4 方向のプレビュー・寸法が出る。「GLB をダウンロード」「STL をダウンロード」でファイルにできる（STL は 3D プリンター向け）
4. 直したいときは「台本を入力欄に写す」で台本を戻し、直して「作る」。直すたびに新しい 3D モデルとして残る（いらないものは「削除」）

うまくいかないとき：

| 画面の表示 | すること |
|---|---|
| 「台本にエラーがあります：…」 | 横の「コピー」でエラーを写し、外部の LLM に貼って直してもらう |
| 「計算が 10 秒以内に終わりませんでした…」 | 台本を軽くしてもらう（くり抜き（cut）の数を減らす、など） |
| 「できた 3D モデルが大きすぎます…」・「計算が異常終了しました…」 | 分割数（segs）・細分化（subsurf）を減らしてもらう |
| 「load・import は使えません…」 | ファイルを読み込まない台本に書き直してもらう |
| 「部品が ○ 個に分かれています」 | 部品が離れている。意図した形でなければ、部品が重なるように直してもらう |
| 「3D モデルを作るサービスに接続できません」 | forma-runner が止まっている（「9.」） |

- 寸法はメートルで計算し、画面では cm（1m 以上は m）で出す
- 作るのに失敗した台本は保存しない。作れた 3D モデルは本人しか見られない
- 計算は 1 本ずつ順に行う。何人かが同時に「作る」を押すと、後の人は待つ

### 効果音の使いかた（利用者に伝えること）

効果音は、作りたい音を**英語で**書いて作る（Stable Audio Open 1.0）。日本語はほとんど読めない（日本語の文字があると、欄の下に注意が出る。送るのは止めない）。

1. 左のメニューの「効果音」を開き、「作りたい音」に英語で書く（例：`three knocks on a wooden door`、`heavy rain falling on a tin roof`）。例のボタンを押すと、その文が入る
2. 必要なら「除きたい音」（例：`music`）、長さ（0.1〜10.0 秒、0.1 秒刻み。最初は 0.5 秒）、ステップ（10〜50。最初は 25。多いほど丁寧だが時間がかかる）、シード（空なら毎回変わる）を入れ、「生成する」を押す
3. 下の「生成の一覧」に「待ち」「生成中（○秒）」と出て、終わると「完了」になる。その場で再生でき、「ダウンロード」で FLAC のファイル（`sound-{番号}.flac`）にできる
4. 少し変えて作り直すときは「同じ設定で入力」で設定を入力欄に戻し、直して「生成する」。シードも同じにすると、ほぼ同じ音になる（シードを空にすると毎回変わる）

かかる時間の目安（ステップ 25。ほかの生成を待つ時間は含まない）：

| 長さ | 時間 |
|---|---|
| 1 秒以下 | 約 70 秒 |
| 3 秒 | 約 80 秒 |
| 10 秒 | 約 2 分半 |

- 生成は全員で 1 件ずつ順に行う（画像生成とは別の順番）。1 人が待ち・生成中にできるのは、すべてのプロジェクトを通して 3 件まで（4 件目は「生成の待ちは 3 件までです…」）
- 待ち・生成中の生成は「取り消す」で止められる。いらない生成は「削除」で消す（音も聞けなくなる）
- 作った音は本人しか見られない（管理者も見られない）
- ライセンス：Stability AI Community License のモデル。研究・非商用の利用は無料。**会社の業務で使う（商用の利用）ときは、Stability AI への登録が要る**（年間の売上が 100 万ドルを超える組織は、企業向けのライセンスが要る）。画面の一番下と README の「使っているモデルとライセンス」に、表記とライセンスの本文へのリンクがある。作った音を外に出すときは、利用者がこの決まりを守る

うまくいかないとき：

| 画面の表示 | すること |
|---|---|
| 「失敗しました：ComfyUI に接続できません」 | comfyui が止まっている（「9.」）。起動し直してから「同じ設定で入力」で作り直す |
| 「失敗しました：効果音のモデル「○○」が ComfyUI にありません」 | モデルのファイルがない（「5.」の「効果音のモデル」） |
| 「失敗しました：時間内に生成が終わりませんでした」 | 30 分たっても終わらなかった。メモリ不足のおそれ（「9.」）。長さ・ステップを減らして作り直す |
| 「失敗しました：効果音を生成できませんでした」 | backend のログ（`docker compose logs --tail 100 backend`）を見る。作り直して同じなら、設定を変える |
| 「失敗しました：生成が中断されました」 | 生成中に backend が起動し直した。作り直す |
| 思った音にならない | 英語で、音の元・場所・様子を具体的に書く（例：`footsteps walking on gravel, slow`）。「除きたい音」に入らないでほしい音を書く。シードを空にして何度か作る |

---

## 5. モデル・LoRA の追加と、プロジェクトへの許可

モデルの追加・削除は画面ではなく、コマンドとファイルの配置で行う。追加しただけではだれも使えない。**プロジェクトの詳細で許可して、初めてメンバーが使える**。

> 追加・削除の前後には、`-IncludeModels` 付きでバックアップを取る（「8.」）。

### LLM（Ollama）

最初から使うモデル（LLM の `qwen2.5:0.5b`・`gemma3:270m`、埋め込み用の `granite-embedding:278m`、画像生成の SD1.5 と LCM-LoRA、画像検索の CLIP・DINOv2、効果音の Stable Audio Open 1.0 と T5-base）は、次のコマンドでまとめて入れられる（インターネットへの接続が要る。合わせて約 10GB）。

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-models.ps1
```

- ComfyUI と画像検索のファイルは、すでにあればダウンロードしない。Ollama のモデルは毎回 Ollama のサイトに問い合わせる（入っていて新しければ、ほぼ時間はかからない）
- 画像検索のモデル（約 950MB）と効果音のモデル（約 5.7GB）は Hugging Face から取る。ダウンロードが遅いことがある（2026-11〜12 の時点で毎秒 200KB ほどのときがあり、効果音のモデルは数時間かかることがある）

ほかのモデルを追加・削除する（モデルの名前は Ollama のサイト https://ollama.com/library で調べる）：

```powershell
docker compose exec ollama ollama list                 # 入っているモデルを見る
docker compose exec ollama ollama pull llama3.2:1b     # 追加する（例）
docker compose exec ollama ollama rm llama3.2:1b       # 削除する（例）
```

- 追加したら、管理画面の「LLM」の一覧に出る（開いたままの画面には出ないので、ブラウザの再読み込み（F5）をする）。プロジェクトの詳細の「利用できる LLM」で許可する
- CPU だけで動かすため、大きいモデル（数 GB 以上）は遅く、メモリも足りなくなる。1B 前後までを目安にする
- **`granite-embedding:278m` は消さない**。RAG の埋め込みに使う（消すと文書の登録と RAG チャットが使えなくなる）
- 削除したモデルを許可していたプロジェクトでは、許可の一覧に「（Ollama にありません）」と出る。チェックを外して保存する

### 画像生成モデル・LoRA（ComfyUI）

ファイル（`.safetensors`）を次のフォルダに置く。ComfyUI の起動し直しは要らず、管理画面の「画像生成モデル」を開き直す（F5）と一覧に出る。消すときはファイルを消す。

| 種類 | フォルダ |
|---|---|
| 画像生成モデル（チェックポイント） | `data\comfyui\models\checkpoints` |
| LoRA | `data\comfyui\models\loras` |

- SD1.5 の系統のモデル・LoRA を使う（今のワークフローは SD1.5 向け。512×512）
- サンプラーの「lcm」は LCM-LoRA（`lcm-lora-sdv1-5.safetensors`）と一緒に使う前提。LCM-LoRA を使わないときは「euler」を選び、ステップ数を増やす
- プロジェクトの詳細の「利用できる画像生成モデル」「利用できる LoRA」で許可する
- 消したファイルを許可していたプロジェクトでは、許可の一覧に「（ComfyUI にありません）」と出る。チェックを外して保存する
- ファイルで足したモデル・LoRA は `setup-models.ps1` では入れ直せない。入手元（URL）を記録しておく（「10.」）
- 画像生成モデルを読み込むと、ComfyUI はメモリを約 8GB 使う
- 効果音のモデル（`stable-audio-open-1.0.safetensors`）も `checkpoints` にあるが、画像生成モデルの一覧には出ない（許可もできない）

### 効果音のモデル（ComfyUI）

効果音は、モデルが 1 つに決まっている（Stable Audio Open 1.0 と、文章の読み取りの T5-base）。`setup-models.ps1` で次の場所に入る。管理画面での許可はなく、プロジェクトの「有効な機能」で「効果音」を選べば、メンバーはすぐに使える。

| ファイル | フォルダ |
|---|---|
| `stable-audio-open-1.0.safetensors`（約 4.9GB） | `data\comfyui\models\checkpoints` |
| `t5-base.safetensors`（約 0.9GB） | `data\comfyui\models\text_encoders` |

- **ファイルを消さない・名前を変えない**。ないと、効果音の生成が「効果音のモデル「○○」が ComfyUI にありません」で失敗する。ファイル名を変えるときは `.env` の `SOUND_MODEL`・`SOUND_TEXT_ENCODER` も合わせ、`docker compose up -d backend` を実行する
- 効果音のモデルを読み込むと、ComfyUI はメモリを約 6GB（最大 約 9GB）使う。画像生成と交互に使うと最大 約 13GB になり、ほかのコンテナと合わせてメモリが足りなくなることがある（`01_architecture.md` の「メモリ不足のおそれ」）
- Stability AI Community License のモデル。会社の業務で使うときの決まりは、効果音の画面と README の説明を見る

### 画像検索のモデル（image-embedder）

画像検索のモデル（同じキャラの検索の CLIP `openai/clip-vit-base-patch32`、類似画像の検索の DINOv2 `facebook/dinov2-base`）は、`setup-models.ps1` で `data\image-embedder\hf` に入る。追加・取り替えはしない（決まった版を使う）。

- **モデルを取り替えない**。登録した画像の特徴は、このモデルで作ったもので、別のモデル・別の版に変えると、登録済みの画像と検索の結果が合わなくなる
- `data\image-embedder\hf` のファイルを消すと、image-embedder が起動しなくなる（「9.」）。消してしまったら `setup-models.ps1` を実行する

---

## 6. ナレッジ・画像ライブラリの登録

### ナレッジと文書

ナレッジは、RAG チャットで根拠にする文書の集まり。作成・文書の登録は管理者だけが行う。1 つのナレッジを複数のプロジェクトに割り当てられる。

1. 「ナレッジ」→「ナレッジを追加」で、名称・説明を入れる。作ると詳細の画面に移る
2. 「文書を追加」で、ファイルを選ぶ（複数選べる）
   - 形式：`.txt`・`.md`（UTF-8）。Word・PDF は登録できないので、テキストにしてから登録する
   - 大きさ：1 ファイル 1MB・30 万文字まで
3. 文書の状態が「待機中」→「処理中」→「完了」に変わるのを待つ（裏で 1 件ずつ埋め込みを作る。画面は 3 秒ごとに更新される）
   - 「エラー」になったら、下に出る理由を見て、原因（Ollama が止まっている、など）を直してから「やり直す」
4. プロジェクトの詳細の「利用できるナレッジ」で割り当てる。そのプロジェクトで RAG を有効にし、「利用できる LLM」を 1 つ以上許可しておく

- 文書を直したいときは、古い文書を「削除」してから登録し直す（同じナレッジに同じ名前の文書は置けない）
- 削除した文書は検索の対象から外れる。過去の RAG の回答の根拠は残る
- 使わなくなったナレッジは「アーカイブする」（RAG チャットで選べなくなる。解除すれば戻る）

### 画像ライブラリと画像

画像ライブラリは、画像検索で探す対象の画像の集まり。作成・画像の登録は管理者だけが行う。1 つのライブラリを複数のプロジェクトに割り当てられる。

1. 「画像ライブラリ」→「画像ライブラリを追加」で、名称・説明を入れる。作ると詳細の画面に移る
2. 「画像を追加」で、画像を選ぶ（複数選べる。ドラッグ＆ドロップでもよい）→「登録する」
   - 形式：JPEG・PNG・WebP。AVIF・GIF などは、画像の編集ソフトなどで変換してから登録する
   - 大きさ：1 枚 10MB まで。一度に選べるのは 200 枚まで、1 つのライブラリに 1,000 枚まで
   - 1 枚ずつ順に送る。途中で「中止」を押すと、送っている 1 枚が終わったところで止まる
   - 登録できなかった画像は、理由がダイアログに出る。もう一度「登録する」を押すと、登録できなかったもの・送っていないものだけを送る
3. 画像の状態が「待機中」→「処理中」→「完了」に変わるのを待つ（裏で 1 枚ずつ特徴を作る。1 枚 1 秒ほど。画面は 3 秒ごとに更新される）
   - 「エラー」になったら、下に出る理由を見る。「接続できません」なら image-embedder が動いているかを確かめ（「9.」）、「やり直す」。「読み込めませんでした」なら、画像を変換し直して、削除してから登録し直す
4. プロジェクトの詳細の「利用できる画像ライブラリ」で割り当てる。そのプロジェクトで画像検索を有効にしておく

- 画像を差し替えたいときは、古い画像を「削除」してから登録し直す（同じライブラリに同じ名前の画像は置けない）
- 画像は DB に入るため、たくさん登録するとバックアップ（「8.」）が大きくなる（1,000 枚・平均 1MB で約 1GB）
- 使わなくなったライブラリは「アーカイブする」（画像検索で選べなくなる。解除すれば戻る）

---

## 7. 利用状況・操作ログの見かた

### 利用状況（`/admin/usage`）

プロジェクト × ユーザーごとに、チャット・RAG の送信数、トークン数（入力 / 出力）、画像の生成の回数（枚数）を表で出す。

- 期間は「今月」「先月」「期間を指定」（最長 400 日）から選ぶ。プロジェクト・ユーザーで絞り込める
- 一般ユーザーは、ユーザーメニューの「利用状況」（`/account/usage`）で、自分の分だけを見られる
- 利用量の上限はない。使いすぎ（PC が重い原因など）を見つけるのに使う
- トークン数は 2026-11-21 より前の分を数えていない。途中で止めた応答のトークンも数えない

### 操作ログ（`/admin/audit-logs`）

誰が、いつ、何をしたかを新しい順に 100 行ずつ出す（「さらに読み込む」で続きを出す）。自動では更新しないので、「再読み込み」を押す。

- 記録するもの：ログイン（成功・失敗）・ログアウト・パスワードの変更、管理画面での変更、チャット・RAG の送信、画像の生成・取り消し・削除、3D モデルの作成・名前の変更・削除など
- 記録しないもの：画面を見ただけの操作、メッセージの本文・プロンプト・パスワード
- 絞り込み：期間、ユーザー、操作の種類（ログイン・管理・チャット・RAG・画像生成・画像検索・3D モデル）、プロジェクト

よく見る場面：

| 知りたいこと | 絞り込み |
|---|---|
| 不正なログインの試み | 操作の種類「ログイン」で、「ログインの失敗」が続いていないか（「内容」に理由が出る） |
| だれが設定を変えたか | 操作の種類「管理」 |
| ある人が何をしたか | ユーザー |

- 操作ログは消えずにたまり続ける（古い行を消す仕組みはない。モックの規模では問題にならない）

---

## 8. バックアップと復元

仕組みの詳細は `docs/specs/07_backup.md`。ここでは日々の手順を書く。

### 手でバックアップを取る

コンテナが動いている状態で実行する（アプリを止める必要はない）。

```powershell
# DB と .env（数秒で終わる）。backups\<日時>\ にできる
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1

# モデルのファイルも含める（約 10GB、数分。モデルの追加・削除の前後に）。backups\models\<日時>\ にできる
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -IncludeModels -Destination backups\models -Keep 3
```

- 最後に「バックアップが完了しました」とフォルダの場所が出れば成功。名前が `.part` で終わるフォルダは、途中で失敗したもの
- 保存先のフォルダごとに、古いものから消えて、DB だけのものは 7 つ、モデルを含むものは 3 つが残る
- **モデルを含むバックアップは、必ず `-Destination backups\models` を付けて別のフォルダに取る**。`backups\` に取ると、毎日のバックアップに押し出されて 1 週間ほどで消える（`backups\models` は毎日のバックアップでは消えない）

### 毎日自動で取る（タスク スケジューラ）

PowerShell で、プロジェクトのフォルダに移ってから、次をまとめて貼り付けて実行する（毎日 12:30 に取る例。時刻は PC を使っている時間にする）。管理者の権限は要らない。

```powershell
$root = (Get-Location).Path
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\backup.ps1`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At '12:30'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'LocalAIStudio-Backup' -Action $action -Trigger $trigger -Settings $settings -Description 'ローカルAIスタジオの DB と .env のバックアップ'
```

- Windows にサインインしていて、Docker Desktop とコンテナが動いているときだけ取れる。PC が止まっていて時刻を過ぎたときは、次に起動したときに取る（`-StartWhenAvailable`）。ただし、サインインの直後で Docker Desktop の起動が間に合わないと、その日の分は「db のコンテナが動いていません」で失敗する（次の日にまた取る）
- ノート PC でも、バッテリーで動いているときに取れるようにしてある（`-AllowStartIfOnBatteries` など）
- 登録したらすぐに試す。**30 秒ほど待ってから** 結果を見る。`LastTaskResult` が `0` なら成功で、`backups\` に新しいフォルダができている。`267009`（実行中）なら、もう少し待って見直す。ほかの数なら失敗なので、`powershell -ExecutionPolicy Bypass -File scripts\backup.ps1` を手で実行して、出たメッセージを見る

  ```powershell
  Start-ScheduledTask -TaskName 'LocalAIStudio-Backup'
  Get-ScheduledTaskInfo -TaskName 'LocalAIStudio-Backup' | Select-Object LastRunTime, LastTaskResult
  ```

- ふだんも、ときどき（週に 1 回、PC の外へ写すとき）`backups\` に毎日のフォルダができているかを見る
- 時刻を変える・やめるとき：

  ```powershell
  Set-ScheduledTask -TaskName 'LocalAIStudio-Backup' -Trigger (New-ScheduledTaskTrigger -Daily -At '17:00')
  Unregister-ScheduledTask -TaskName 'LocalAIStudio-Backup' -Confirm:$false
  ```

- プロジェクトのフォルダを動かしたら、登録し直す（フォルダの場所を覚えているため）

### 復元する

**戻すと、バックアップを取ったあとの変更（会話・生成・操作ログなど）はなくなる。** 戻す前に、必ず今の状態のバックアップを取る。

1. 今の状態を取る。`-Keep 8` を付ける（付けないと、`backups\` に 7 つあるとき、いちばん古いもの＝これから戻すかもしれないものが消える）

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -Keep 8
   ```

2. （任意）戻したいバックアップの中身を、別の DB に戻して確かめる。ここでも「yes と入力してください」と出るので `yes` と入れる。表示される行数（ユーザー数・会話数など）を見て、確かめたら消す

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000 -Database studio_restore_check
   docker compose exec db dropdb -U studio studio_restore_check
   ```

   （`-U studio` の `studio` は `.env` の `POSTGRES_USER` の値）

3. 戻す。「よろしければ yes と入力してください」と出たら `yes` と入れる。backend はスクリプトが止めて、戻したあとに起動する

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000
   # モデルのファイルも戻すとき（モデルを含むバックアップだけ）
   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\models\20261121-153000 -IncludeModels
   ```

4. 1 分ほど待ってから、ログインできることを確かめる。できなければ backend のログを見る（`docker compose logs --tail 50 backend`）

- `backups\<日時>\info.txt` に、取ったときのコードの版（Git のコミット）が書いてある。今のコードより新しい版のバックアップを戻すと backend が起動しないので、コードをその版に合わせる
- `-IncludeModels` で戻しても、バックアップのあとに足したモデルは消えない（いらなければ「5.」の手順で消す）
- モデルを含むバックアップは DB も含むので、DB も一緒にそのときの状態に戻る。DB は新しい毎日のバックアップから戻したいときは、モデルを含むバックアップを先に戻し、そのあと毎日のバックアップを `-IncludeModels` なしで戻す
- `.env` はスクリプトでは戻らない。PC を作り直したときなどは、バックアップのフォルダの `.env` をプロジェクトのフォルダへ手で写す。`.env` を変えたあとは `docker compose up -d` で反映する（`docker compose restart` では反映されない）

### PC を作り直したとき（別の PC に移すとき）

1. README.md の「セットアップ」の 1・2（`.env` を作る、`docker compose up -d --build`）を行う。`.env` はバックアップのものを写す
2. モデルを含むバックアップ（PC の外へ写したもの）があれば、それを `restore.ps1 -IncludeModels` で戻し、続けて最新の毎日のバックアップを `-IncludeModels` なしで戻す。なければ DB だけ戻し、`scripts\setup-models.ps1` でモデルを入れ直す（それ以外に追加したモデルは、記録しておいた名前・入手元から「5.」の手順で入れ直す）

---

## 9. 障害時の対応

まず次の 3 つで様子を見る。

```powershell
docker compose ps                         # どのコンテナが止まっているか
docker compose logs --tail 100 backend    # 直近のログ（backend の部分を ollama・comfyui などに変える）
docker stats --no-stream                  # コンテナごとの CPU・メモリの使用量
```

| 症状 | 確かめること・対応 |
|---|---|
| 画面が開かない | Docker Desktop が動いているか。`docker compose ps` で frontend・backend が `Up` か。止まっていれば `docker compose up -d` |
| 画面は開くが、ログインや操作で「サーバーに接続できませんでした」などになる | backend のログを見る。`docker compose restart backend`。コードを更新した直後は、起動し直すだけで直ることが多い |
| 画面は開くが、どの操作もエラーになる（backend は動いている） | 画面のサーバーから backend への転送が止まっていることがある（画面のサーバーが自動で起動し直したあとに起きる）。`docker compose restart frontend` |
| 管理画面の「システムの状態」で DB が「異常」 | `docker compose ps` で db を見る。`docker compose restart db` のあと `docker compose restart backend` |
| チャット・RAG で「Ollama に接続できません」、LLM の一覧が 503 | `docker compose restart ollama`。ログ（`docker compose logs --tail 100 ollama`）にメモリ不足が出ていないか |
| チャットの応答が遅い・来ない | CPU で 1 件ずつ順に作るため、ほかの人の応答や文書の埋め込みを待っていることがある。初めの 1 回はモデルの読み込みで遅い。5 分たっても始まらなければ、「停止」して送り直す |
| 画像生成の一覧が 503、生成が「ComfyUI に接続できません」で失敗する | `docker compose restart comfyui`（使えるようになるまで少し時間がかかる。http://localhost:8188 が開けば起動している）。失敗した生成は「同じ設定で入力」から作り直す |
| image-embedder が `Restarting` を繰り返す・`Up` にならない | ログ（`docker compose logs --tail 100 image-embedder`）を見る。モデルのファイルが見つからない（`OSError` など）なら `scripts\setup-models.ps1` を実行する。起動の直後は、モデルの読み込みで 30 秒ほど使えない |
| forma-runner が `Restarting` を繰り返す・`Up` にならない | ログ（`docker compose logs --tail 100 forma-runner`）を見る。`Forma の版が違います` なら、イメージを作り直す（`docker compose build forma-runner`）。forma-runner が動いていなくても、3D モデル以外の機能は使える |
| 画像の生成が「待ち（前に N 件）」「待ち（次に始まります）」のまま進まない | 生成は全員で 1 件ずつ順に処理する（1 枚 30 秒〜1 分）。前の生成を待っている。進まないときは `docker compose restart backend`（生成中だったものは「生成が中断されました」になる） |
| 画像生成が「画像生成モデル「○○」が ComfyUI にありません」で失敗する | ファイルが消えた・名前が変わった。「5.」のフォルダを確かめる |
| 効果音が「ComfyUI に接続できません」で失敗する | 画像生成と同じく `docker compose restart comfyui`。失敗した生成は「同じ設定で入力」から作り直す |
| 効果音の生成が「待ち」のまま進まない | 効果音も全員で 1 件ずつ順に処理する（1 件 約 70 秒〜2 分半。「4.」の目安）。画像生成とは別の順番で、ComfyUI が画像と効果音を順に処理するため、画像生成が混んでいると遅くなる。進まないときは `docker compose restart backend`（生成中だったものは「生成が中断されました」になる） |
| 効果音が「効果音のモデル「○○」が ComfyUI にありません」で失敗する | ファイルが消えた・名前が変わった。「5.」の「効果音のモデル」のフォルダと `.env` の `SOUND_MODEL`・`SOUND_TEXT_ENCODER` を確かめる。消えていれば `scripts\setup-models.ps1` を実行する |
| 文書が「エラー」になる | 理由を見る。「Ollama に接続できません」なら ollama を起動し直し、「埋め込みモデル…が Ollama にありません」なら `scripts\setup-models.ps1` を実行してから「やり直す」 |
| PC 全体が重い、コンテナが勝手に止まる、生成が途中で失敗する | メモリ不足のおそれ。`docker stats --no-stream` を見る。Docker に約 16GB の環境では、複数の機能を同時に使うと足りなくなることがある（ComfyUI は画像生成モデルの読み込みで約 8GB 使う。機能ごとの量は `docs/specs/01_architecture.md` の「メモリ不足のおそれ」）。モデルは使い終わってもメモリに残るので、メモリを多く使っているコンテナを `docker compose restart <サービス名>` で起動し直すと空く。重い機能は同時に使わないよう利用者に伝える。Docker Desktop の設定（Resources）で割り当てたメモリを確かめ、使わないモデルを減らす |
| ディスクが足りない | `docker system df` で Docker の使用量を見る。`backups\` の古いバックアップ・`data\comfyui\output\`（ComfyUI の画面で試した画像。アプリは使わない）を消す。使わないモデルを消す（「5.」） |
| DB の中身がおかしい（誤操作で消した、など） | 「8.」の復元。戻すとバックアップのあとの変更はなくなるので、影響を利用者に伝えてから行う |

- PC を起動し直すと直ることも多い。生成中・埋め込み中だったものは、backend の起動時に、生成は「生成が中断されました」、文書は「待機中」に戻ってやり直される
- 直らないときは、`docker compose logs --tail 200 <コンテナ名>` の結果を保存して、開発担当に渡す

---

## 10. 運用ルール

### パスワード・アカウント

- `.env` の `POSTGRES_PASSWORD`・`INITIAL_ADMIN_PASSWORD` は、**初めて起動する前に** `.env.example` の値（`change-me` など）から変える。`POSTGRES_PASSWORD` は DB を初めて作るときに使われ、あとから `.env` だけを変えても DB のパスワードは変わらない（変えると backend が DB に接続できなくなる）
- 最初の管理者は、ログインしたらすぐにパスワードを変える
- パスワードは 8 文字以上。ほかのサービスと同じものを使わない
- 管理者は 2 人以上にしておく（1 人が使えなくなっても、ほかの管理者が戻せるように）。ふだんの利用は一般ユーザーで行い、管理者のアカウントは設定のときに使ってもよい
- アカウントを共有しない（操作ログで、だれの操作か分からなくなる）
- 初期パスワードは本人にだけ伝え、最初のログインで変えてもらう

### 利用者の追加・削除

- 追加：依頼を受けたら「4.」の「利用者を追加する」の手順で作り、使うプロジェクトのメンバーにだけ加える
- 削除：退職・異動のときは、その日のうちにユーザーを「無効」にする（削除はできない。データは残る）。プロジェクトから外すだけでよいときは「外す」
- 月に 1 回、ユーザーとメンバーの一覧を見て、不要な人が残っていないか確かめる

### バックアップ

| 何を | いつ | どうやって |
|---|---|---|
| DB と `.env` | 毎日 | タスク スケジューラで自動（「8.」） |
| モデルを含めて全部 | モデルを追加・削除したとき（前後） | `backup.ps1 -IncludeModels -Destination backups\models -Keep 3` を手で（「8.」） |
| DB と `.env` を PC の外へ写す | 週に 1 回 | 下記 |
| モデルを含むバックアップを PC の外へ写す | モデルを追加・削除したとき（あと） | 下記と同じ手順で、`backups\models\` のいちばん新しいフォルダを写す |
| 復元できるかの確認 | 月に 1 回 | 「8.」の復元の 2.（別の DB に戻して行数を見る） |

PC の外へ写す手順（週に 1 回）：

1. `backups\` の中で、いちばん新しいフォルダ（名前が日時のもの。`.part` で終わるものは除く）を選ぶ
2. 外付けディスクや、社内のファイルサーバーの決めた場所へ、フォルダごと写す
3. 写し先でも古いものを消し、数世代（例：4 週分）を残す

- **バックアップには `.env`（DB のパスワード）とパスワードのハッシュ、業務データのすべてが入る**。写し先は、運用の担当者だけが読めるようにする。持ち出し用の USB メモリなど、なくしやすいものには写さない
- モデルを含むバックアップは大きい（約 3.4GB）ので、毎週は写さず、モデルを変えたときだけ写す。写し先では最新の 1 つを残せばよい
- `setup-models.ps1` 以外で追加したモデルは、名前と入手元（Ollama のモデル名、ファイルの URL）を記録しておく（モデルを含むバックアップがないときに入れ直すため）

### ネットワーク

- インターネットに公開しない（ルーターのポートの転送などをしない）
- ComfyUI（8188）・Ollama（11434）はログインなしで使え、DB（5432）・backend（8000）も PC の外へ開いている。利用者の PC から使うのは画面（5173）だけなので、ほかのポートには社内のネットワークのほかの PC から届かないようにする（Windows のファイアウォールなど。設定の手順はこの手順書では試していない）

### 記録

- 次のことをしたら、日時・内容・理由を記録しておく（操作ログに残らないため）：モデルの追加・削除、復元、「3.」のコマンドでのパスワードの設定し直し、`.env` の変更、コンテナ・PC の起動し直しを伴う障害の対応

---

## 付録：この手順書で試したこと

2026-11-21 に、開発用の PC（Windows 11、PowerShell 5.1）で次を試した。

| 手順 | 結果 |
|---|---|
| 「3.」の管理者を戻すコマンド | バックアップを別の DB に戻して試した。パスワードが変わり（新しいパスワードで照合が通り、古いものは通らない）、管理者・有効になった。ないログイン ID では `user not found` と出て終了コード 1 |
| 「5.」の LoRA のファイルの配置 | `data\comfyui\models\loras` に置くと、ComfyUI を起動し直さずに一覧に出て、消すと一覧から消えた |
| 「8.」のタスク スケジューラ | 登録 → すぐに実行で `LastTaskResult` が `0` になり、DB・`.env`・`info.txt` のバックアップができた。時刻の変更・登録の削除もできた（試したタスクは消した。バッテリーの設定（`-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries`）はレビューのあとで足したもので、足した形では実行していない） |
| 「8.」のモデルを含むバックアップの保存先 | `-Destination backups\models -Keep 3` で `backups\models\<日時>\` ができ（中のフォルダも作られた）、そのあと `backups\` に取った毎日の形のバックアップの世代の整理で、`models` は消えなかった（モデルは含めずに試した） |
| 「8.」の別の DB への復元と削除 | `restore.ps1 -Database` で戻り、行数が出た。`dropdb` で消えた |
| 「2.」のほかの PC からのアドレス | 画面のサーバーは、IP アドレスの形のアドレスでは画面を返し、PC の名前では「Blocked request」（403）を返した（この PC の上で、アドレスを変えて確かめた。ほかの PC からは試していない） |
| 「9.」の確認のコマンド | `docker compose ps`・`logs`・`docker stats --no-stream`・`docker system df` が動いた |

試していないもの：ほかの PC からの実際の接続とファイアウォールの設定、モデルの `ollama pull`・`ollama rm`（Ollama の通常の使い方）、PC を作り直したときの手順。復元とバックアップのスクリプトそのものは `docs/specs/07_backup.md` の「6.」で試している。
