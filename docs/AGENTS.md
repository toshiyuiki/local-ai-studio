# 開発ガイドライン

## 1. 言語ルール

- 日本語で応対してください。
- コードのコメントは日本語で記載してください。
- コミットメッセージと Pull Request の説明は日本語で記載してください。
- コミットメッセージと Pull Request の説明に、`Co-Authored-By` などの AI の共同作成者表記や生成元の表記を入れないでください。

## 2. 作業を始める前に

1. このファイルを読む
2. `docs/progress.md` を読み、現在の状況・作業中のブランチ・次にやることを確認する（`docs/progress-archive.md` は読まない）
3. 作業内容に関係する仕様書を、下の「仕様書一覧」から選び、下の「7. 文書の読み方」に従って必要な節だけを読む

## 3. プロジェクト概要

社内向けのローカル生成AI環境「ローカルAIスタジオ」（モック）。
チャット、画像生成、RAG、画像検索、3D モデル、モデル管理を、ユーザー単位・プロジェクト単位で利用できるようにする。
ユーザーは作業するプロジェクトを選び、そのプロジェクトで許可された機能・モデル・RAG・LoRA だけを使える。
Docker Compose 上で、独自開発のアプリ（FastAPI + React）から Ollama（LLM）と ComfyUI（画像生成）、image-embedder（画像検索の特徴。フェーズ7）、forma-runner（3D モデル。フェーズ9）を呼び出す構成とする。

詳細は `docs/specs/00_overview.md` を参照。

## 4. 開発ルール

詳細は `docs/specs/02_dev_workflow.md` を参照。特に次の点を守ること。

- **ブランチ**：`main`・`develop`・`phase/*` には直接コミットしない。作業は `feature/<フェーズ番号>-<内容>` で行い、Pull Request でマージする。`docs/progress.md`・`docs/progress-archive.md` は中身を Git に載せない（Git には空のファイルだけを入れ、手元の中身は `git update-index --skip-worktree` で Git に載せない）
- **仕様が先**：機能の実装前に仕様書を作成・更新し、ユーザーの確認を得る。実装中に仕様の不足や矛盾が見つかったら、実装を止めて仕様書を先に直す
- **テスト**：機能にはテストを書き、テストが通ってからマージする。テストや静的チェックは Docker コンテナ内で実行する
- **記録**：決定事項は会話の中だけで終わらせず、仕様書に書く。作業の区切りでは `docs/progress.md` を更新し、終わった作業は `docs/progress-archive.md` へ移して、progress.md を今の状況と次にやることだけに保つ
- **ホスト環境**：ホストの `python` コマンドは使えない。Python はコンテナ内で実行する

## 5. 仕様書一覧

作業内容に応じて、関連する仕様書だけを読むこと。

| ファイル | 内容 | 読むタイミング |
|---|---|---|
| `docs/progress.md` | 現在の状況、次にやること、開発環境の状態（中身は Git に載せない。Git にあるのは空のファイル） | 作業の開始時に必ず読む（なければ作る） |
| `docs/progress-archive.md` | 終わった作業の記録と経緯（中身は Git に載せない） | ふだんは読まない。過去の経緯を調べるときだけ、見出しを検索して必要な所を読む |
| `docs/operations.md` | 運用手順書（仕様書ではない）。起動・停止、管理者のパスワード、ユーザー・プロジェクトの管理、モデルの追加、ナレッジ、利用状況・操作ログ、バックアップ（タスク スケジューラ）、障害時の対応、運用ルール | 運用の手順に関わる変更（コマンド・画面・スクリプト・`.env` の変更）をしたとき。手順書も合わせて直す |
| `docs/specs/00_overview.md` | 目的・利用者・機能・技術方針・フェーズ・未決事項 | 機能の範囲・フェーズ・未決事項を確かめるとき（概要は上の「3.」で足りる） |
| `docs/specs/01_architecture.md` | 動作環境（CPU のみ）、コンテナ構成、使用するモデル、ディレクトリ構成（フェーズ7の image-embedder、フェーズ9の forma-runner、フェーズ11の voice を含む）、メモリ不足のおそれ（機能ごとのメモリ。16GB で複数の機能を同時に使うと足りなくなる） | Docker やインフラに関わる作業のとき、メモリを多く使う機能を足すとき |
| `docs/specs/02_dev_workflow.md` | ブランチ運用、リリースとタグ（`develop` → `main`、`vX.Y.Z`）、作業の進め方、サブエージェント、品質のルール | ブランチ作成・マージ・リリース・サブエージェントを使うとき |
| `docs/specs/03_ui_policy.md` | UI 方針（画面の基本構成、デザインで決める項目）。フェーズ8のデザイン（暗いテーマと明るいテーマ（ユーザーメニューで切り替え）、ミントのアクセント、グラデーションの背景、すりガラスのパネル、CSS 変数、Noto Sans JP、Material Symbols のアイコン、ロゴ、読み込み中の回る輪の動き（フェーズ23）） | 画面を作成・変更するとき。CSS・アイコンを書くとき |
| `docs/specs/04_backend_base.md` | バックエンドの土台（ディレクトリ構成、ライブラリとバージョン、設定値、Docker、テスト）。フェーズごとの追加は `08_backend_additions.md` | backend を作成・変更するとき |
| `docs/specs/05_frontend_base.md` | フロントエンドの土台（ディレクトリ構成、ライブラリとバージョン、画面の土台、Docker、テスト）。フェーズ8のフォント・アイコンのパッケージ | frontend を作成・変更するとき |
| `docs/specs/06_frontend_architecture.md` | フロントエンドのアーキテクチャ（MVP：View・Presenter・Model の分け方、ディレクトリ構成、依存の向き、テストの分け方）。TanStack Query、API の型の自動作成、共通の UI 部品、画面のアドレスの方針。アイコンの部品・テーマ（フェーズ8）。フェーズ16 以降の共通化・分割は `09_frontend_shared.md` | frontend のコードを作成・変更するとき |
| `docs/specs/07_backup.md` | バックアップと復元（対象、`scripts/backup.ps1`・`restore.ps1` の使い方と処理、確かめ方）。フェーズ6の決定事項（DB と `.env` を毎回、モデルは指定時、`backups/` に 7 世代）。運用の決定事項（毎日タスク スケジューラ、モデルを含むものは `backups/models`、週 1 回 PC の外へ）。フェーズ11の追加（`data/voice` を `voice-models/` へ） | バックアップ・復元の作業や、DB・ボリュームの構成を変えるとき |
| `docs/specs/08_backend_additions.md` | バックエンドのフェーズごとの追加（前は 04 の「9.」〜「20.」）。認証の作業（argon2-cffi、最初の管理者の設定値、起動時のマイグレーション）。フェーズ3（httpx2、`OLLAMA_BASE_URL`、Ollama の呼び出しの置き場所、DB との組み合わせ）。フェーズ4（pgvector、`EMBEDDING_MODEL`、埋め込みの作業者）。フェーズ5（`COMFYUI_BASE_URL`、ComfyUI の呼び出しと生成の作業者の置き場所）。フェーズ7（`IMAGE_EMBEDDER_BASE_URL`・しきい値、image-embedder のライブラリとバージョン）。フェーズ9（`FORMA_RUNNER_BASE_URL`・上限、forma-runner と Forma の版）。フェーズ10（`SOUND_MODEL`・`SOUND_TEXT_ENCODER`、comfyui の text_encoders のマウント、setup-models.ps1）。フェーズ11（`VOICE_BASE_URL`、voice のライブラリとバージョン（numpy<2・transformers<5）、setup-models.ps1）。フェーズ13（外部サービスの httpx2 の例外の分け方、呼び出しの共通の処理の置き場所）。フェーズ14（外部サービスの応答の数の確かめ：大きすぎる整数・NaN・Infinity）。フェーズ15（lifespan の終了時の後片付け：AsyncExitStack）。フェーズ19（長いファイルの分割：admin_projects.py・schemas/admin.py・knowledge_bases.py・image_libraries.py）。フェーズ20（割り当ての置き換え・文書と画像の作業者・作業者のループの共通化）。フェーズ22（終了の処理の途中のキャンセルを出し直す、ボイスの長さの四捨五入）。フェーズ24（`LLM_IMPORT_DIR`・`data/llm-import` のマウント、Ollama の取り込み・削除の呼び出し） | backend を作成・変更するとき（関係するフェーズの節だけ） |
| `docs/specs/09_frontend_shared.md` | フロントエンドの共通化と分割（前は 06 の「9.」〜「12.」）。「利用できるナレッジ」「利用できる画像ライブラリ」の区画の共通化（フェーズ16。kind で切り替える）。文書・画像の処理の状態の共通化（フェーズ17。`services/admin/processingStatus.ts`）。画像生成・効果音・ボイスの生成の一覧の共通化（フェーズ18）。長いファイルの分割（フェーズ19。global.css・useConversationScreen.ts）。画像の画面のクラス名（フェーズ20。generation-form・generation-list・generation・feature-page）、ほかのタブのテーマの反映（フェーズ20）。画像ライブラリの区画の Presenter のテストの追加（フェーズ22） | frontend のコードを作成・変更するとき（関係する節だけ） |
| `docs/specs/10_screen_auth.md` | 画面：ログイン、ログイン状態の管理、ユーザーメニュー、ログアウト、パスワードの変更 | ログインまわりの画面を作成・変更するとき |
| `docs/specs/11_screen_user_project.md` | 画面：プロジェクトの選択と切り替え、画面のアドレス（`/projects/{id}/...`・`/admin/...`）、サイドバー、管理画面（ユーザー・プロジェクト・メンバー）、追加する UI 部品、TanStack Query の設定、プロジェクトの詳細の配置（カード・2 列。「12.」。フェーズ24） | プロジェクトまわり・管理画面を作成・変更するとき |
| `docs/specs/12_screen_chat.md` | 画面：チャット（会話の一覧、送信とストリーミングの表示、停止、タイトルの変更・削除）、LLM の管理（LLM の一覧、プロジェクトで利用できる LLM）。LLM のファイルからの取り込みと削除（「8.」。フェーズ24） | チャット・LLM の管理の画面を作成・変更するとき |
| `docs/specs/13_screen_rag.md` | 画面：ナレッジの管理（一覧・詳細・文書の追加）、プロジェクトの「利用できるナレッジ」、RAG チャット（ナレッジの選択、根拠の表示） | ナレッジ・RAG チャットの画面を作成・変更するとき |
| `docs/specs/14_screen_image.md` | 画面：画像生成モデル・LoRA の管理（一覧、プロジェクトの「利用できる画像生成モデル・LoRA」）、画像生成（入力欄、生成の一覧・状態の表示、取り消し・削除） | 画像生成モデル・LoRA の管理・画像生成の画面を作成・変更するとき |
| `docs/specs/15_screen_usage_audit.md` | 画面：利用状況（管理者の `/admin/usage`、自分の `/account/usage`。期間・絞り込み・表）、操作ログ（`/admin/audit-logs`。絞り込み・さらに読み込む） | 利用状況・操作ログの画面を作成・変更するとき |
| `docs/specs/16_screen_image_search.md` | 画面：画像ライブラリの管理（一覧・詳細・画像の追加）、プロジェクトの「利用できる画像ライブラリ」、画像検索（同じキャラ・類似画像の切り替え、結果のグリッド）、一般ユーザーの画像ライブラリの閲覧（「8.」。フェーズ8） | 画像ライブラリ・画像検索の画面を作成・変更するとき |
| `docs/specs/17_screen_layout.md` | 画面：画面の配置（フェーズ8）。左のメニュー（機能・画像ライブラリ・管理者の「管理画面」）、チャット・RAG の右のカラム（会話の履歴）、ヘッダーのプロジェクトの切り替え・ユーザーメニューの見た目、会話の履歴の日付での分け方、デザインの作業の分け方、フッターと読み込み中の回る輪（フェーズ23） | 画面の配置・サイドバー・ヘッダー・会話の一覧の置き場所・フッター・読み込み中の表示を作成・変更するとき |
| `docs/specs/18_screen_model3d.md` | 画面：3D モデル（台本の入力、LLM 用の説明のコピー、エラーのコピー、詳細（3D 表示・4 方向のプレビュー・寸法・部品の数の知らせ・GLB と STL のダウンロード）、一覧）。フェーズ9。クリップボードと手でコピーするダイアログ（「8.」。フェーズ12）、そのダイアログの入力欄の見た目と `queryClient.query`（「9.」。フェーズ14） | 3D モデルの画面を作成・変更するとき |
| `docs/specs/19_screen_sound.md` | 画面：効果音（英語の説明の入力・例・日本語の注意、生成の一覧・再生・ダウンロード、ライセンスの説明、README に書くこと）。フェーズ10 | 効果音の画面を作成・変更するとき |
| `docs/specs/1A_screen_voice.md` | 画面：ボイス（文章・声・スタイル・速さ・強さ・高さの入力、声の一覧、生成の一覧・再生・ダウンロード、ライセンスの説明、README に書くこと）。フェーズ11 | ボイスの画面を作成・変更するとき |
| `docs/specs/20_api_auth_user_project.md` | API：認証（セッション・Cookie）、ユーザー管理、プロジェクト管理、メンバー | 認証・ユーザー・プロジェクトの API を作成・変更・利用するとき |
| `docs/specs/21_api_llm_chat.md` | API：Ollama との接続、LLM の管理とプロジェクトへの許可、会話・メッセージの送信（NDJSON のストリーミング）。フェーズ3の決定事項（ストリーミング、履歴を共有しない、httpx2、Ollama のテストの方法）。GGUF のファイルからの取り込みと LLM の削除（「9.」。フェーズ24） | LLM・チャットの API を作成・変更・利用するとき |
| `docs/specs/22_api_rag.md` | API：ナレッジ・文書の登録・プロジェクトへの割り当て、埋め込みの作業者、RAG の会話（検索・根拠・NDJSON）。フェーズ4の決定事項（文書登録は管理者だけ、txt・md を JSON で送る、裏で埋め込む） | ナレッジ・RAG の API を作成・変更・利用するとき |
| `docs/specs/23_api_image.md` | API：ComfyUI との接続、画像生成モデル・LoRA の管理とプロジェクトへの許可、生成の作業者・ワークフロー、画像生成（ジョブ・取り消し・削除・画像の取得）。フェーズ5の決定事項（生成画像は共有しない、ジョブと定期的な確認、DB に保存、lcm・euler） | 画像生成の API を作成・変更・利用するとき |
| `docs/specs/24_api_usage_audit.md` | API：利用量（集計・期間）、操作ログ（一覧・記録する操作の一覧・記録のしかた）。フェーズ6の決定事項（利用量の上限なし、操作ログの範囲、SSO は使わない） | 利用量・操作ログの API を作成・変更するとき、API に変更の操作を足すとき（操作ログの記録が要る） |
| `docs/specs/25_api_image_search.md` | API：image-embedder との接続、画像ライブラリ・画像の登録・プロジェクトへの割り当て、特徴を作る作業者、画像検索、利用者の画像ライブラリの画像の一覧（「11.」。フェーズ8）。フェーズ7の決定事項（CLIP と DINOv2、しきい値、新しいコンテナ、試しの結果） | 画像ライブラリ・画像検索の API や image-embedder を作成・変更・利用するとき |
| `docs/specs/26_api_model3d.md` | API：3D モデル（Forma）。forma-runner（台本の計算・上限・LLM 用の説明・STL への変換・イメージの作り方）、3D モデルの作成・一覧・名前の変更・削除・ファイルの取得。フェーズ9の決定事項（外部の LLM の台本を貼る、別のプロセスで時間・メモリの上限、失敗は保存しない）と試しの結果 | 3D モデルの API や forma-runner を作成・変更・利用するとき |
| `docs/specs/27_api_sound.md` | API：効果音（ComfyUI と Stable Audio Open 1.0）。ComfyUI との接続の追加、生成の作業者・ワークフロー、効果音の生成（ジョブ・取り消し・削除・音の取得）、操作ログ。フェーズ10の決定事項（モデルは 1 つに固定、英語で入力、0.1〜10.0 秒、ステップ 25）と試しの結果 | 効果音の API を作成・変更・利用するとき |
| `docs/specs/28_api_voice.md` | API：ボイス（Style-Bert-VITS2）。voice のコンテナ（声の置き方・API・イメージの作り方）、生成の作業者、ボイスの生成（声の一覧・ジョブ・取り消し・削除・音の取得）、操作ログ。フェーズ11の決定事項（新しいコンテナ、フォルダの声を選ぶ、setup-models.ps1 で取る、300 文字）と試しの結果 | ボイスの API や voice を作成・変更・利用するとき |
| `docs/specs/31_data_llm_chat.md` | データ：project_llm_models、conversations、messages のテーブル定義 | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/32_data_rag.md` | データ：knowledge_bases、documents、document_chunks（pgvector）、project_knowledge_bases、message_sources、conversations への列の追加 | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/33_data_image.md` | データ：project_image_models、project_loras、image_generations、generated_images（画像は bytea）のテーブル定義 | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/34_data_usage_audit.md` | データ：messages へのトークン数の列の追加、audit_logs（操作ログ）のテーブル定義 | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/35_data_image_search.md` | データ：projects への image_search_enabled の追加、image_libraries、library_images（画像は bytea、特徴は vector(512)・vector(768)）、project_image_libraries | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/36_data_model3d.md` | データ：projects への model3d_enabled の追加、model3d_items（台本・GLB・プレビューは bytea、寸法・部品の数など） | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/37_data_sound.md` | データ：projects への sound_enabled の追加、sound_generations（音は bytea） | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/38_data_voice.md` | データ：projects への voice_enabled の追加、voice_generations（音は bytea） | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/30_data_auth_user_project.md` | データ：users、sessions、projects、project_members のテーブル定義 | これらのテーブルやマイグレーションを作成・変更するとき |
| `docs/specs/40_auth_permission.md` | ロール、権限、プロジェクトの設定項目、データの帰属 | 認証・権限・プロジェクトに関わる機能を作るとき |

## 6. 仕様書の運用ルール

- 仕様書は `docs/specs/` に置き、ファイル名の先頭に番号を付ける（00〜09 全体、10〜 機能、20〜 API、30〜 データ、40〜 認証・権限、90〜 決定ログ）。10〜19 のように範囲の番号が埋まったら、`1A`・`1B` … と英大文字を続ける（フェーズ11の `1A_screen_voice.md` から。並べたとき 19 の後ろに来る）
- 仕様書を追加・変更したら、上の「仕様書一覧」も更新する
- 未決事項が決まったら、該当する仕様書に反映し、決定理由を残す

## 7. 文書の読み方（読み込む量を減らす）

- 仕様書・手順書は、全体を読まない。まず見出し（`^#` で始まる行）を検索して行番号を知り、必要な節だけを行の範囲を指定して読む。言葉で探せるときは、その言葉を検索して前後の行だけを読む
- 全体を読むのは、その仕様書を大きく書き直すときだけにする
- 一度読んだ節は、同じ会話の中で読み直さない（変更したときを除く）
- サブエージェントには `docs/progress.md` を読ませない。作業ブランチ、読むべき仕様書の節、決まったこと、守る制約は、依頼の文に書いて渡す
