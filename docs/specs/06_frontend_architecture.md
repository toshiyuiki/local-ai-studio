# 06. フロントエンドのアーキテクチャ

> ステータス：決定（2026-11-14）

frontend のコードの分け方の決まり。画面（pages）と、処理を持つ部品（components）は、MVP（Model・View・Presenter）の形で作り、表示（View）をできるだけ処理から切り離す。
ライブラリとバージョン、Docker、テストの実行方法は `05_frontend_base.md` を参照。backend の構成は今のまま（`04_backend_base.md`）。

## 1. 目的

- 表示（View）を props だけで決まるようにし、デザインを決めたとき（`03_ui_policy.md`）に、処理に触らずに作り直せるようにする
- View と処理（Presenter）を別々にテストできるようにし、テストを簡単にする
- 画面が増えても（管理画面、チャット、画像生成、RAG）、コードの置き場所に迷わないようにする

## 2. 役割

| 役割 | React での形 | やること | やらないこと |
|---|---|---|---|
| View | 関数コンポーネント（`XxxView.tsx`） | props を受け取って表示する。操作されたら、props で受け取った関数を呼ぶ | 表示に関わらない状態を持つ、API を呼ぶ、画面を移る、Context を読む |
| Presenter | カスタムフック（`useXxxPresenter.ts`） | 状態を持ち、操作に応じて Model を呼び、View に渡す値と関数を作る。画面の移動を決める | JSX を返す |
| Model | 普通の関数と型（`services/`、画面のフォルダの中） | API の呼び出し、データの型、画面に依存しない処理（入力の確認、エラーの文言、戻る画面の決定など） | React に依存する（フック・JSX・Context を使う） |
| Page | 関数コンポーネント（`XxxPage.tsx`） | Presenter と View をつなぐ。画面の移動のための `<Navigate>` を描画する | ほかの処理 |

```
Page ── Presenter（useXxxPresenter） ── Model（services/、画面だけの関数）── api/client.ts ── backend
  │          │ viewProps
  └──── View（XxxView）
```

### View の決まり

- props だけで表示が決まるようにする
- 表示だけに関わる状態（メニューの開閉、ホバーなど）と、そのための DOM の操作（メニューの外を押したときに閉じる、など）は、View の中に持ってよい
  - データ、API、画面の移動、ログイン状態に関わる状態は、Presenter に置く
- `services/`・`contexts/`・`api/` を import しない（ESLint で禁止する。「6.」）
  - 型だけの import（`import type`）は使ってよい
- リンク（React Router の `<Link>`・`<NavLink>`）は表示の一部として使ってよい。`useNavigate` などのフックは使わない

### Presenter の決まり

- 名前は `use` で始め、View に渡す値と関数を `viewProps` として返す。ほかに Page が使う値（移る先など）があれば、`viewProps` と並べて返す
- Context（ログイン状態）、`services/` の関数、React Router のフック（`useNavigate`・`useLocation`）を使ってよい
- 表示の文言や、どのメッセージを出すかは Presenter（または画面の Model）で決め、View には文字列で渡す
- Presenter が長くなった（目安 400 行を超えた）画面は、区画ごとのフック（`use<画面><区画>.ts`。例：`useModel3dScriptForm.ts`）に分けてよい。区画のフックは、その区画の状態・問い合わせ・送信を持ち、その区画の View の props（`viewProps`）を返す。ほかの区画や画面の Presenter が使う値・関数（例：読み込みが 403 か、台本の区画の今の入力、台本の区画に写す関数）は `viewProps` と並べて返し、区画どうしは画面の Presenter を通して渡す（3D モデルの画面では、台本の区画 → 詳細の向きだけ）。画面の Presenter（`use<画面>Presenter.ts`）は、プロジェクト・画面のアドレスを読み、区画のフックを呼んで `viewProps` にまとめる。区画のフックは画面の Presenter からだけ呼び、テストは画面の Presenter を通して行う（分ける前のテストをそのまま使う。フェーズ12。`feature/12-model3d-presenter-split`）

### 状態や処理がない画面・部品

- 「ページが見つかりません」のように、状態も処理もない画面は、`XxxPage.tsx` だけでよい（Page が View を兼ねる）
- ヘッダー・サイドバーのように表示だけの部品は、View だけでよい

## 3. ディレクトリ構成

> `feature/2-user-project`・`refactor/2`・`feature/3-llm-models`・`feature/3-chat` で作ったファイル（2026-11-14）と、`refactor/3` で移したファイル・`feature/4-knowledge`・`feature/4-rag-chat` で作ったファイル（2026-11-19）、`feature/5-image-models` で作ったファイル（2026-11-20）、`feature/6-audit-log`・`feature/6-usage` で作ったファイルと `refactor/6` で足したファイル（2026-11-21）、`feature/7-*` で作ったファイルと `refactor/7` で足し・移したファイル、`feature/8-layout` で変えたファイル（2026-11-26）、`feature/8-image-library-view` で作ったファイルと `refactor/8` で移したファイル（2026-11-27）、フェーズ8のデザインの作業（`feature/8-design-*`・`feature/8-light-theme` など）と `refactor/8-shared` で足した共通の部品（2026-11-28）を反映した。`feature/9-model3d-screen` で作ったファイル（2026-12-03）と、`refactor/9` で足し・移したファイル（2026-12-04）も反映した。`feature/10-sound-screen` で作ったファイル（2026-12-05）と、`refactor/10` で足したファイルも反映した

```
frontend/src/
├── main.tsx                        # QueryClientProvider・BrowserRouter で包む
├── App.tsx                         # ルーティングの定義（11_screen_user_project.md の「1.」）
├── queryClient.ts                  # TanStack Query の既定の設定（再試行・ウィンドウに戻ったときの取り直し）
├── api/
│   ├── client.ts                   # HTTP の共通処理（fetch、エラー、401 の扱い、ストリーミングの apiFetchStream、本文を文字列のまま返す apiFetchText（feature/9-model3d-screen）、
│   │                               #   `/api` のアドレスを作る apiUrl）。どの機能にも属さない
│   └── generated/
│       └── types.gen.ts            # backend の OpenAPI から作った型（手で直さない。「8.」）
├── services/                       # Model：複数の画面で使う、React に依存しない処理と型
│   ├── theme/
│   │   └── themePreference.ts      # テーマの選択の型・ブラウザへの保存と読み出し・実際のテーマの決め方（feature/8-light-theme）
│   ├── auth/
│   │   ├── authApi.ts              # login・logout・fetchMe・changePassword、401 の判定・期限切れの処理の登録
│   │   ├── types.ts                # AuthUser・MeResponse など
│   │   ├── redirectPath.ts         # ログイン後に戻る画面のパス
│   │   └── passwordRules.ts        # パスワードの文字数の規則（パスワードの変更と管理画面で使う）
│   ├── health/
│   │   ├── healthApi.ts
│   │   └── types.ts
│   ├── chat/                       # チャット：chatApi.ts（会話・送信のストリーミング）、types.ts、queryKeys.ts、paths.ts（画面のアドレス）
│   ├── rag/                        # RAG の会話：ragApi.ts（会話・送信のストリーミング）、types.ts、queryKeys.ts、paths.ts（画面のアドレス）
│   ├── images/                     # 画像生成：imagesApi.ts（一覧・作成・取り消し・削除）、types.ts、queryKeys.ts、paths.ts（画像のアドレス）
│   │                               #   imageFile.ts（画像のファイルの base64 化と形式・大きさの確認。画像ライブラリの画像の追加と画像検索で共通）
│   │                               #   （imageFile.ts の拡張子から形式（MIME タイプ）を決める imageMimeTypeFromName は、refactor/7 で画像検索の Model から移した）
│   ├── imageSearch/                # 画像検索：imageSearchApi.ts（検索、ライブラリの画像の一覧、サムネイル・元の画像のアドレス）、types.ts、queryKeys.ts、
│   │                               #   librarySelection.ts（ライブラリの選び方・選択肢・選択欄の値の変換、ライブラリがないときの文言。画像検索と画像ライブラリの画面で共通。
│   │                               #   refactor/8 で両方の画面の Model から移した）（16_screen_image_search.md）
│   ├── model3d/                    # 3D モデル：model3dApi.ts（一覧・1 件・作成・名前の変更・削除・LLM 用の説明）、types.ts、queryKeys.ts、
│   │                               #   paths.ts（画面のアドレス、API のパス（LLM 用の説明を含む）、プレビュー・GLB・STL のアドレスとファイルの種類の型）（18_screen_model3d.md。feature/9-model3d-screen）
│   ├── sound/                      # 効果音：soundApi.ts（一覧・作成・取り消し・削除）、types.ts、queryKeys.ts、
│   │                               #   paths.ts（API のパス、音（FLAC）のアドレス）（19_screen_sound.md。feature/10-sound-screen）
│   ├── voice/                      # ボイス：voiceApi.ts（声の一覧、生成の一覧・作成・取り消し・削除）、types.ts、queryKeys.ts（声の一覧・生成の一覧）、
│   │                               #   paths.ts（API のパス、音（FLAC）のアドレス）（1A_screen_voice.md。feature/11-voice-screen）
│   ├── generations/
│   │   ├── generationStatus.ts     # 生成のジョブで共通の、状態の表示・色・経過時間・取り直すかの判定と間隔・説明の先頭 100 文字（画像生成・効果音・ボイスで共通。
│   │   │                           #   feature/10-sound-screen で pages/images/imageGenerationList.ts から移した。取り直す間隔の generationsRefetchInterval は refactor/10 で足した）
│   │   └── createError.ts          # 生成の作成のエラーを画面ですることに変える共通の処理（3 画面の toCreateErrorAction が使う。フェーズ18 の「11.」の①）
│   ├── clipboard/
│   │   └── clipboard.ts            # クリップボードへの写し（copyText。writeText、なければ execCommand。写せないときは ClipboardError。3D モデルの説明とエラーのコピーで共通。feature/9-model3d-screen、18 の「8.」で見直し）
│   ├── conversation/               # チャットと RAG で共通の会話（13_screen_rag.md の「4.」）
│   │   ├── types.ts                # 共通の会話・メッセージ・ストリーミングの行の型、会話の種類（chat・rag）
│   │   ├── conversationKinds.ts    # 種類ごとの API・問い合わせのキー・画面のアドレス・根拠を出すか・一覧の名前の下の文言
│   │   ├── conversationModel.ts    # 会話の画面の Model（もとの pages/chat/chatModel.ts。文言、表示の組み立て、ストリーミングの行・根拠の反映、
│   │   │                           #   会話の取得の状態、送信のエラーの扱い、モデルの最初の値）
│   │   ├── ndjson.ts               # NDJSON の行の読み込み、ストリーミングの行の形の確認（StreamLineFormatError）
│   │   ├── validation.ts           # 入力の確認（メッセージ・タイトル）
│   │   ├── historyGroups.ts        # 会話の履歴を日付で分ける（今日・昨日・今週・今月・月ごと。17 の「4.」。feature/8-history-groups）
│   │   └── format.ts               # 会話の名前（タイトルがなければ「新しい会話」）
│   │                               # （ndjson.ts・validation.ts・format.ts は、refactor/4 で services/chat/ から移した。
│   │                               #   読み込みのエラーの errorMessages.ts は、refactor/5 で errors/loadErrors.ts へ移した）
│   ├── projects/                   # プロジェクトの利用
│   │   ├── projectsApi.ts          # GET /api/projects/{id}
│   │   ├── types.ts                # ProjectResponse・ProjectImageLibrarySummary・FeatureKey など
│   │   ├── queryKeys.ts            # 問い合わせのキー
│   │   ├── features.ts             # 機能の並び・名前・画面のアドレス、最初の機能。画像ライブラリの画面のアドレス・名前（IMAGE_LIBRARIES_LABEL）・出せるか（hasImageLibraries）と、プロジェクトを切り替えたときに
│   │   │                           #   移る先（projectSwitchPath。feature/8-layout）
│   │   └── lastProject.ts          # 最後に使ったプロジェクトの保存・読み込み（localStorage）、`/` で移る先
│   ├── admin/                      # ユーザー・プロジェクト・メンバー・LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリの管理
│   │   ├── usersApi.ts
│   │   ├── projectsApi.ts          # プロジェクトとメンバー
│   │   ├── llmModelsApi.ts         # LLM の一覧、プロジェクトで許可する LLM
│   │   ├── imageModelsApi.ts       # 画像生成モデル・LoRA の一覧、プロジェクトで許可する画像生成モデル・LoRA
│   │   ├── knowledgeBasesApi.ts    # ナレッジ・文書、プロジェクトに割り当てるナレッジ
│   │   ├── imageLibrariesApi.ts    # 画像ライブラリ・画像（サムネイル・元の画像のアドレス）、プロジェクトに割り当てる画像ライブラリ（16_screen_image_search.md）
│   │   ├── imageUpload.ts          # 画像の追加の Model（選んだファイルの確認、1枚ずつ順に送る処理・中止・結果の集計）
│   │   ├── auditLogsApi.ts         # 操作ログの一覧（before_id・1回 100 行）
│   │   ├── auditLogFormat.ts       # 操作ログの表示（action の日本語、対象・ユーザー・detail の表示、操作の種類・期間の選択肢）
│   │   ├── filterOptions.ts        # 「すべて」付きのユーザー・プロジェクトの選択肢、toOptionalId（利用状況の管理者の画面と操作ログ。refactor/6）
│   │   ├── types.ts
│   │   ├── queryKeys.ts
│   │   ├── validation.ts           # 入力の確認（ログイン ID・表示名・パスワード・名称・説明）
│   │   ├── format.ts               # ロール・状態・モデルのサイズの表示（日時は text/dateTime.ts、件数は text/countFormat.ts）
│   │   ├── processingStatus.ts     # ナレッジの文書・画像ライブラリの画像の処理の状態（待機中・処理中の判定・取り直す間隔・表示・色。フェーズ17 の「10.」）
│   │   └── errorMessages.ts        # エラーの文言（403・detail・エラー番号、Ollama・ComfyUI に接続できない 503）
│   ├── errors/
│   │   ├── loadErrors.ts           # 利用者の画面（チャット・RAG・画像生成、会話の一覧、自分の利用状況、画像ライブラリ）の読み込みのエラーの判定（403・404）と文言
│   │                               #   （refactor/5 で conversation/errorMessages.ts から移した。管理画面は admin/errorMessages.ts）
│   │                               #   取得の状態の型 QueryState と、読み込み中と表示するかの isLoadingQuery（失敗したあとの取り直しの間も読み込み中）は、
│   │                               #   管理画面（pages/admin/loadStatus.ts）とも共通。404 の判定 isNotFoundError も admin/errorMessages.ts から書き出し直す（refactor/8-shared）
│   │   └── operationErrors.ts      # 利用者の画面の操作（取り消し・名前の変更・削除）のエラーの文言 toOperationErrorMessage（API のメッセージ、エラー番号。期限切れは出さない）。
│   │                               #   画像生成と 3D モデルの画面で共通（refactor/9 で両方の画面の Model から移した）
│   ├── usage/                      # 利用量：usageApi.ts（/api/admin/usage・/api/auth/me/usage）、types.ts、queryKeys.ts
│   ├── period/
│   │   └── period.ts               # 期間（今月・先月・期間を指定）から from・to を作る、期間の入力の確認（操作ログ・利用状況の画面）
│   ├── routing/
│   │   └── routeParams.ts          # 画面のアドレスの ID を数値にする
│   └── text/
│       ├── charCount.ts            # 文字数の数え方（サロゲートペアを1文字）
│       ├── tenths.ts               # 小数第 1 位までの数の読み取りと表示（効果音の長さ、ボイスの速さ・強さ・高さ。
│       │                           #   feature/11-voice-screen で pages/sound/soundForm.ts から移した）
│       ├── nameInitial.ts          # 表示名の頭文字（ヘッダーのユーザーメニューの丸いアイコン。feature/8-layout）
│       ├── countFormat.ts          # 件数の表示（「12,034」。管理画面と画像検索の画面。refactor/7 で admin/format.ts から移した）
│       ├── statusTone.ts           # 状態の文字の色の種類の型 StatusTone（warning・success・danger。画面の Model が状態から決め、View の StatusText が使う。
│       │                           #   「8.」の「共通の UI 部品」。feature/8-design-adjust）
│       └── dateTime.ts             # 日時の表示（「2026-11-13 10:00」。管理画面と画像生成の画面。refactor/5 で admin/format.ts から移した。
│                                   #   秒までの「2026-11-21 10:00:05」は操作ログの画面）
├── contexts/                       # 画面全体で共有する状態（React に依存するので services の外）
│   ├── AuthContext.tsx             # ログイン状態、login・logout・refreshMe（自分の情報の取り直し）
│   ├── RequireAuth.tsx             # ログインしていなければ /login へ移す
│   └── ThemeContext.tsx            # テーマ（OS に合わせる・暗い・明るい）の状態と、<html> の data-theme への反映（「8.」の「テーマ」。feature/8-light-theme）
├── layouts/                        # 画面の土台。処理を持つものは画面と同じ形にする
│   ├── AppLayout.tsx               # ヘッダーと、その下の領域
│   ├── LayoutBodyView.tsx          # サイドバー（左、ある画面だけ）・メイン・右のカラム（aside。チャット・RAG の「会話の履歴」。feature/8-layout）
│   ├── NoSidebarLayout.tsx         # サイドバーのない画面（`/`、パスワードの変更など）
│   ├── ProjectLayout/              # /projects/:projectId（プロジェクトの取得、左のメニュー（機能・画像ライブラリ・管理者の「管理画面」）、
│   │                               #   チャット・RAG の画面の右のカラム。17_screen_layout.md）
│   │   ├── ProjectLayout.tsx
│   │   ├── useProjectLayoutPresenter.ts
│   │   ├── ProjectLayoutView.tsx
│   │   ├── projectLayoutMessages.ts  # この土台だけで使う Model（エラーの文言）
│   │   └── projectOutletContext.ts   # 下の画面へ、取得したプロジェクトを渡す（useOutletContext）
│   └── AdminLayout/                # /admin（管理者かの確認、管理のメニュー）
│       ├── AdminLayout.tsx
│       ├── useAdminLayoutPresenter.ts
│       └── AdminLayoutView.tsx
├── components/                     # 共通の部品
│   ├── ui/                         # 共通の UI 部品（「8.」）
│   │   ├── Button.tsx・TextField.tsx・Message.tsx
│   │   ├── Table.tsx・Dialog.tsx・ConfirmDialog.tsx  # Table は任意で合計などの行（footer、tfoot）を出せる。
│   │   │                           #   その行の最初のセルは行の見出し（th scope="row"）
│   │   ├── SelectField.tsx・CheckboxField.tsx・TextAreaField.tsx  # SelectField・TextAreaField は hideLabel でラベルを読み上げにだけ残せる（フェーズ8。17 の「11.」）
│   │   ├── Form.tsx                # フォーム（送信で画面を読み込み直さず onSubmit を呼ぶ。noValidate）
│   │   ├── FieldErrorText.tsx・useFieldError.ts  # 入力欄の近くのエラー（aria-invalid・aria-describedby）
│   │   ├── FieldLabel.tsx          # 入力欄のラベル（SelectField・TextAreaField の hideLabel で、読み上げにだけ残す。refactor/8-design）
│   │   ├── FileInput.tsx・FileDropZone.tsx  # ファイルを選ぶ欄（選んだあとに値を消す）、ドラッグ＆ドロップの領域（ドラッグ中の強調、disabled）。
│   │   │                           #   画像ライブラリの画像の追加と画像検索で使う（refactor/7 で 2 つの View から共通にした）
│   │   ├── classNames.ts           # クラス名をつなぐ関数（共通の UI 部品で使う。refactor/8-design）
│   │   ├── Icon.tsx・icons.ts      # アイコン（「8.」の「アイコン」。icons.ts は使うアイコンの SVG の一覧。feature/8-design-base）
│   │   ├── StatusText.tsx          # 状態の文字（色を付ける。03 の「4.」の「色」の注。feature/8-design-adjust）
│   │   ├── ReloadableError.tsx     # 読み込みのエラーと「再読み込み」のボタン（ログイン状態の確認・会話・会話の一覧・プロジェクト・画像生成の一覧・
│   │   │                           #   画像ライブラリの画像・管理画面の LoadStatusView で共通。refactor/8-shared）
│   │   ├── LoadingText.tsx         # 「読み込み中…」（role="status"。読み込み中の表示で共通。refactor/8-shared）
│   │   ├── ImagePreviewDialog.tsx  # 元の画像を大きく表示するダイアログ（中身は呼び出し側、下に「閉じる」。画像ライブラリの管理画面・
│   │   │                           #   画像ライブラリの画面・画像検索で共通。refactor/8-shared）
│   │   ├── ImageThumbnailButton.tsx  # サムネイルのボタン（「○○を大きく表示」。クラスは呼び出し側が渡す。同じ 3 か所で共通。refactor/8-shared）
│   │   ├── ManualCopyDialog.tsx    # クリップボードに写せなかったときに、手でコピーしてもらうダイアログ（文をすべて選んで出す。3D モデルの説明とエラーのコピー。
│   │   │                           #   18 の「8.」。feature/12-model3d-clipboard）
│   │   ├── SaveButton.tsx          # フォームの「保存する」（主ボタン、送信中は「保存中…」。管理画面の詳細の区画と会話の名前の変更で共通。refactor/8-shared）
│   │   ├── OptionalMessage.tsx     # あるときだけ出すメッセージ（種類と文言。管理画面の区画とパスワードの変更で共通。refactor/8-shared）
│   │   ├── useAutoResizeTextArea.ts  # 複数行の入力欄の高さを入力に合わせる（メッセージの入力欄。View の中で使う。17 の「11.」）
│   │   └── useDropdown.ts          # ヘッダーのメニューの開閉（View の中で使う）
│   ├── Header.tsx                  # 表示だけ（View のみ）
│   ├── Sidebar.tsx                 # 表示だけ（View のみ）。項目は呼び出し側が渡す。項目の前に区切りの線を入れられる（separatorBefore。
│   │                               #   feature/8-layout で、メニューの下に部品を差し込む children を消した）
│   ├── LazyPage.tsx                # 画面を開いたときに読み込む部品を作る lazyPage（読み込み中・読み込めないときの表示。App.tsx で使う。
│   │                               #   05 の「4.」の「画面ごとの読み込み」。feature/12-route-code-split）
│   ├── ProjectFeatureView.tsx      # 表示だけ（View のみ）。機能の画面の見出しと本文（チャット・RAG・画像生成・画像検索が無効なときの画面で使う。
│   │                               #   refactor/3 で pages/project-feature/ から移した）
│   ├── user-menu/                  # 処理を持つ部品は、画面と同じ形にする
│   │   ├── UserMenu.tsx
│   │   ├── useUserMenuPresenter.ts
│   │   └── UserMenuView.tsx
│   ├── project-switcher/           # ヘッダーのプロジェクトの切り替え
│   │   ├── ProjectSwitcher.tsx
│   │   ├── useProjectSwitcherPresenter.ts
│   │   └── ProjectSwitcherView.tsx
│   ├── filters/                    # 利用状況と操作ログの絞り込みで共通の部品（refactor/6）
│   │   ├── FilterSelectView.tsx    # 絞り込みの選択欄（View のみ。型 SelectFilter）
│   │   ├── PeriodFilterView.tsx    # 期間の選択欄と「期間を指定」の日付の入力欄（View のみ。型 PeriodFilter）
│   │   └── usePeriodFilter.ts      # 期間の state・「期間を指定」を初めて選んだときの日付・期間の計算の結果と View に渡す値（Presenter で使う共通のフック）
│   ├── generations/                # 画像生成・効果音・ボイスの生成の一覧で共通（refactor/10。フェーズ18 で View とフックを足した）
│   │   ├── useElapsedNow.ts        # 生成中の経過時間に使う今の時刻（生成中の生成がある間だけ 1 秒ごとに数え直す。Presenter で使う共通のフック）
│   │   ├── useGenerationList.ts    # 生成の一覧の処理（取得・2 秒ごとの取り直し・経過時間・取り消し・削除と確認・一覧の上のエラー）と、
│   │   │                           #   一覧の View に渡す値。Presenter で使う共通のフック（フェーズ18 の「11.」の③）
│   │   ├── GenerationListView.tsx  # 生成の一覧の共通の表示（クラス名の前置きと 1 件の中身は各画面の View が渡す。フェーズ18 の「11.」の②）
│   │   └── GenerationAudioView.tsx # 効果音・ボイスの音の再生とダウンロード（フェーズ18 の「11.」の②）
│   ├── conversation/               # チャットと RAG で共通の会話の画面
│   │   ├── useConversationScreen.ts  # 会話の画面の共通のフック（もとの useChatPresenter の中身。種類で切り替える。送信の部分は useConversationSend.ts）
│   │   ├── useConversationSend.ts    # 送信の部分（作成中のやり取り・通信中の送信と通信を切る処理・会話の作成とアドレスの置き換え・
│   │   │                             #   ストリーム・停止・取り直し）。フェーズ19 で分けた（この文書の「12.」の②）
│   │   ├── ConversationView.tsx・ConversationMessageListView.tsx・ConversationComposerView.tsx  # 画面・メッセージの一覧・入力欄
│   │   └── ConversationRenameDialog.tsx・useConversationRenameDialogPresenter.ts・ConversationRenameDialogView.tsx
│   ├── conversation-list/          # チャット・RAG の画面の会話の一覧（ProjectLayout が種類を渡し、右のカラム「会話の履歴」に出す。
│   │                               #   feature/8-layout で、出す場所を左のサイドバーから右のカラムへ変えた）
│   │   ├── ConversationList.tsx
│   │   ├── useConversationListPresenter.ts
│   │   └── ConversationListView.tsx
│   └── model3d-viewer/             # 3D 表示（18_screen_model3d.md の「3.」「4.」。feature/9-model3d-screen）。表示だけの部品（View と同じ扱い。services・contexts・api を使わない）
│       ├── Model3dViewer.tsx       # 入口。本体を React.lazy で読み込み、読み込み中・本体を読み込めないとき（エラーの境界）の表示を持つ
│       ├── Model3dViewerCanvas.tsx # 本体（React.lazy で読み込む）。three.js の部分を container に作り、読み込み中・失敗・「向きを戻す」を出す
│       ├── Model3dViewerFailed.tsx # 「3D 表示を読み込めませんでした」の表示（上の 2 つの部品で共通。refactor/9）
│       ├── model3dScene.ts         # three.js の部分（WebGLRenderer・GLTFLoader・OrbitControls。React に依存しない。テストではこれを差し替える）
│       └── model3dViewerProps.ts   # 2 つの部品で共通の props の型と、失敗の文言
├── pages/
│   ├── login/
│   │   ├── LoginPage.tsx
│   │   ├── useLoginPresenter.ts
│   │   ├── LoginView.tsx
│   │   └── loginMessages.ts        # この画面だけで使う Model（エラーの文言など）
│   ├── usage/                      # /admin/usage・/account/usage（利用状況。15_screen_usage_audit.md の「2.」）
│   │   ├── AdminUsagePage.tsx・AccountUsagePage.tsx  # Page は画面ごと、Presenter・View は共通（管理者の画面か自分の画面かを渡す）
│   │   ├── useUsagePresenter.ts・UsageView.tsx  # 読み込みのエラーの文言は、管理者の画面が admin/errorMessages.ts、自分の画面が errors/loadErrors.ts
│   │   └── usageModel.ts           # この画面だけで使う Model（数の表示、表の行・合計の行、期間の選択肢、文言）
│   ├── password-change/
│   │   ├── PasswordChangePage.tsx
│   │   ├── usePasswordChangePresenter.ts
│   │   ├── PasswordChangeView.tsx
│   │   ├── passwordValidation.ts   # この画面だけで使う Model（入力の確認）
│   │   └── passwordChangeMessages.ts # この画面だけで使う Model（エラー・成功の文言）
│   ├── project-select/             # `/`（最後に使ったプロジェクトへ移る、参加していないときの表示）
│   │   ├── ProjectSelectPage.tsx
│   │   ├── useProjectSelectPresenter.ts
│   │   └── ProjectSelectView.tsx
│   ├── chat/                       # /projects/:projectId/chat/:conversationId?（12_screen_chat.md）
│   │   └── ChatPage.tsx・useChatPresenter.ts  # components/conversation/ の共通のフック・View を使う
│   ├── rag/                        # /projects/:projectId/rag/:conversationId?（13_screen_rag.md の「3.」）
│   │   ├── RagPage.tsx・useRagPresenter.ts  # 共通のフック・View に、ナレッジの選択・表示を加える
│   │   └── ragModel.ts             # この画面の Model（ナレッジの選択、送れないときの文言、「ナレッジ：○○」）
│   ├── images/                     # /projects/:projectId/images（14_screen_image.md の「3.」）
│   │   ├── ImagesPage.tsx・useImagesPresenter.ts・ImagesView.tsx
│   │   ├── ImageGenerationFormView.tsx   # 入力欄
│   │   ├── ImageGenerationListView.tsx   # 生成の一覧（共通の components/generations/GenerationListView.tsx に、画像の並び・プロンプト・設定の要約を渡す。フェーズ18）
│   │   ├── imageGenerationForm.ts        # この画面の Model（入力の確認、本文への変換、同じ設定で入力、選択肢が変わったときの整理）
│   │   └── imageGenerationList.ts        # この画面の Model（設定の要約、一覧の1件、エラーの文言。状態の表示・経過時間・取り直すかの判定は
│   │                                     #   services/generations/generationStatus.ts、経過時間の数え直しは components/generations/useElapsedNow.ts
│   │                                     #   （components/generations/useGenerationList.ts の中で使う）。
│   │                                     #   取り消し・削除のエラーの文言は services/errors/operationErrors.ts）
│   ├── image-search/               # /projects/:projectId/image-search（16_screen_image_search.md の「4.」〜「6.」）
│   │   ├── ImageSearchPage.tsx・useImageSearchPresenter.ts・ImageSearchView.tsx
│   │   ├── ImageSearchFormView.tsx       # ライブラリ・種類・画像の選択
│   │   ├── ImageSearchResultsView.tsx    # 結果のグリッド（元の画像のダイアログを含む）
│   │   └── imageSearchModel.ts           # この画面の Model（検索し直すかの判定、エラーの文言、表示の組み立て）
│   ├── image-libraries/            # /projects/:projectId/image-libraries（一般ユーザーの画像ライブラリの閲覧。16_screen_image_search.md の「8.」）
│   │   ├── ImageLibrariesPage.tsx・useImageLibrariesPresenter.ts・ImageLibrariesView.tsx  # View はグリッドと元の画像のダイアログを含む
│   │   └── imageLibrariesModel.ts        # この画面の Model（ライブラリの説明、件数・大きさの文言、エラーの文言）
│   ├── model3d/                    # /projects/:projectId/model3d/:itemId?（18_screen_model3d.md。feature/9-model3d-screen）
│   │   ├── Model3dPage.tsx・useModel3dPresenter.ts・Model3dView.tsx  # Presenter は区画のフックをまとめる（プロジェクト・アドレス・403 の取り直し・無効の表示）
│   │   ├── useModel3dScriptForm.ts       # 台本の区画のフック（入力・作る・LLM 用の説明の取得とコピー・エラーのコピー・手でコピーするダイアログ）。フェーズ12 で分けた
│   │   ├── useModel3dDetail.ts           # 詳細のフック（1 件の取得・名前の変更・台本を写す・削除・確認のダイアログ）。フェーズ12 で分けた
│   │   ├── useModel3dList.ts             # 一覧のフック（一覧の取得・カード）。フェーズ12 で分けた
│   │   ├── model3dPresenterShared.ts     # 区画のフックで共通の処理（区画のフックの引数の型、プロジェクト・一覧の取り直し、変わった 3D モデルのキャッシュへの反映、プロジェクトが変わったら送信を外す）。フェーズ12 で分けた
│   │   ├── Model3dScriptFormView.tsx     # 台本の区画（LLM 用の説明のコピー、お知らせ、台本のエラーとコピー。手でコピーするダイアログを含む）
│   │   ├── Model3dDetailView.tsx         # 詳細（3D 表示・プレビュー・名前の変更・数値・知らせ・ダウンロード・台本。確認のダイアログを含む）
│   │   ├── Model3dListView.tsx           # 自分の 3D モデルの一覧（カード）
│   │   └── model3dModel.ts               # この画面の Model（入力の確認、文字数・寸法・数値の表示、ダウンロードのファイル名、部品の数の知らせ、
│   │                                     #   置き換えの確認をするか、エラーの文言。名前の変更・削除のエラーの文言は services/errors/operationErrors.ts）
│   ├── sound/                      # /projects/:projectId/sound（19_screen_sound.md。feature/10-sound-screen。作りは画像生成と同じ）
│   │   ├── SoundPage.tsx・useSoundPresenter.ts・SoundView.tsx  # View は一番下にライセンスの説明を出す
│   │   ├── SoundFormView.tsx             # 入力欄（例のボタン、日本語の注意）
│   │   ├── SoundGenerationListView.tsx   # 生成の一覧（共通の GenerationListView.tsx に、説明・設定の要約・音（GenerationAudioView.tsx）を渡す。フェーズ18）
│   │   ├── soundForm.ts                  # この画面の Model（入力の確認、日本語の文字の判定、本文への変換、同じ設定で入力、例・目安の文言）
│   │   ├── soundGenerationList.ts        # この画面の Model（設定の要約、ダウンロードのファイル名、一覧の1件、送信のエラーの文言）
│   │   └── soundLicense.ts               # ライセンスの説明の文言と、本文のアドレス
│   ├── voice/                      # /projects/:projectId/voice（1A_screen_voice.md。feature/11-voice-screen。作りは効果音と同じ）
│   │   ├── VoicePage.tsx・useVoicePresenter.ts・VoiceView.tsx  # View は一番下にライセンスの説明（リンク付き）を出す
│   │   ├── VoiceFormView.tsx             # 入力欄（文字数、声・スタイルの選択欄（読み込み中・声がない・エラーの表示）、数値と説明）
│   │   ├── VoiceGenerationListView.tsx   # 生成の一覧（共通の GenerationListView.tsx に、音の長さ・文章・設定の要約・音（GenerationAudioView.tsx）を渡す。フェーズ18）
│   │   ├── voiceForm.ts                  # この画面の Model（入力の確認、文字数の表示、声を変えたときのスタイルの選び直し、最初の声、
│   │   │                                 #   選択肢、本文への変換、同じ設定で入力、説明・目安の文言。
│   │   │                                 #   声・スタイルの選択欄の状態 toVoiceSelectState と、声がないときの文言。refactor/11 で Presenter から移した）
│   │   ├── voiceGenerationList.ts        # この画面の Model（設定の要約、音の長さ、ダウンロードのファイル名、一覧の1件、送信のエラーの文言）
│   │   └── voiceLicense.ts               # ライセンスの説明の文（リンクの部分とアドレス）
│   ├── project-feature/            # /projects/:projectId（最初の機能へ移る。feature/5-image-gen で「準備中」の画面を消した。
│   │                               #   feature/7-image-libraries で画像検索の仮の「準備中」の画面を置き、feature/7-image-search で消した）
│   │   └── ProjectIndexPage.tsx・useProjectIndexPresenter.ts
│   ├── admin/
│   │   ├── LoadStatusView.tsx      # 管理画面の一覧・詳細の、取得中・エラー・見つからないときの表示
│   │   ├── ArchiveSectionView.tsx  # 詳細の「アーカイブ」の区画（プロジェクト・ナレッジ・画像ライブラリで共通。見出しの id は props。refactor/8-shared）
│   │   ├── NameDescriptionSectionView.tsx  # 詳細の「基本の情報」の区画（名称・説明・保存。ナレッジ・画像ライブラリで共通。refactor/8-shared）
│   │   ├── loadStatus.ts           # 管理画面で共通の Model（取得の状態を表示の状態に変える。Ollama・ComfyUI の 503 の文言）
│   │   ├── formMessage.ts          # 管理画面で共通の Model（フォームの上に出すメッセージ。アーカイブ・解除の結果の文言（refactor/8-shared））
│   │   ├── system-status/          # /admin（もとの pages/home/）
│   │   │   ├── SystemStatusPage.tsx・useSystemStatusPresenter.ts・SystemStatusView.tsx
│   │   │   └── healthStatus.ts
│   │   ├── llm-models/             # /admin/llm-models（LLM の一覧）
│   │   │   └── LlmModelListPage.tsx・useLlmModelListPresenter.ts・LlmModelListView.tsx
│   │   ├── image-models/           # /admin/image-models（画像生成モデル・LoRA の一覧。14_screen_image.md の「2.」）
│   │   │   └── ImageModelListPage.tsx・useImageModelListPresenter.ts・ImageModelListView.tsx
│   │   ├── knowledge-bases/        # /admin/knowledge-bases（ナレッジの一覧・詳細。13_screen_rag.md の「2.」）
│   │   │   ├── KnowledgeBaseListPage.tsx・useKnowledgeBaseListPresenter.ts・KnowledgeBaseListView.tsx
│   │   │   ├── KnowledgeBaseCreateDialog.tsx・useKnowledgeBaseCreateDialogPresenter.ts・KnowledgeBaseCreateDialogView.tsx
│   │   │   ├── KnowledgeBaseDetailPage.tsx・useKnowledgeBaseDetailPresenter.ts・KnowledgeBaseDetailView.tsx
│   │   │   ├── KnowledgeDocumentsSection.tsx・useKnowledgeDocumentsPresenter.ts・KnowledgeDocumentsSectionView.tsx  # 詳細の「文書」の区画（Page が組み立てて View に渡す）
│   │   │   ├── documentFile.ts     # 文書のファイルの確認（拡張子・大きさ・UTF-8・文字数）
│   │   │   ├── knowledgeDocuments.ts  # 文書の表の行、文言（取り直すかの判定は services/admin/processingStatus.ts）
│   │   │   └── knowledgeBaseForm.ts  # 変えた項目の取り出し、アーカイブの確認の文言
│   │   ├── image-libraries/        # /admin/image-libraries（画像ライブラリの一覧・詳細・画像の追加。16_screen_image_search.md の「2.」「3.」）
│   │   │   └── knowledge-bases/ と同じ分け方（一覧・作成のダイアログ・詳細・画像の区画・画像の追加のダイアログと、その Model）
│   │   ├── audit-logs/             # /admin/audit-logs（操作ログ。15_screen_usage_audit.md の「3.」）
│   │   │   └── AuditLogListPage.tsx・useAuditLogListPresenter.ts・AuditLogListView.tsx
│   │   ├── users/
│   │   │   ├── UserListPage.tsx・useUserListPresenter.ts・UserListView.tsx
│   │   │   ├── UserCreateDialog.tsx・useUserCreateDialogPresenter.ts・UserCreateDialogView.tsx
│   │   │   ├── UserDetailPage.tsx・useUserDetailPresenter.ts・UserDetailView.tsx
│   │   │   ├── RoleSelectFieldView.tsx  # ロールの選択欄（追加と詳細で使う）
│   │   │   └── userDetailForm.ts   # この画面だけで使う Model（変えた項目の取り出し、確認の文言）
│   │   └── projects/
│   │       ├── ProjectListPage.tsx・useProjectListPresenter.ts・ProjectListView.tsx
│   │       ├── ProjectCreateDialog.tsx・useProjectCreateDialogPresenter.ts・ProjectCreateDialogView.tsx
│   │       ├── ProjectDetailPage.tsx・useProjectDetailPresenter.ts・ProjectDetailView.tsx
│   │       ├── MemberAddDialog.tsx・useMemberAddDialogPresenter.ts・MemberAddDialogView.tsx
│   │       ├── ProjectLlmModelsSection.tsx・useProjectLlmModelsPresenter.ts・ProjectLlmModelsSectionView.tsx  # 詳細の「利用できる LLM」の区画（Page が組み立てて View に渡す）
│   │       ├── projectLlmModels.ts  # この区画だけで使う Model（並べる LLM、注意の文言）
│   │       ├── ProjectAssignmentSection.tsx・useProjectAssignmentPresenter.ts・ProjectAssignmentSectionView.tsx  # 詳細の「利用できるナレッジ」「利用できる画像ライブラリ」の区画（kind で切り替える。フェーズ16 の「9.」でまとめた）
│   │       ├── projectAssignments.ts  # この区画だけで使う Model（区画ごとの文言、並べるもの、注意の文言）
│   │       ├── ProjectImageAllowanceSection.tsx・useProjectImageAllowancePresenter.ts・ProjectImageAllowanceSectionView.tsx  # 詳細の「利用できる画像生成モデル」「利用できる LoRA」の区画（kind で切り替える）
│   │       ├── projectImageAllowances.ts  # この区画だけで使う Model（区画ごとの文言、注意の文言）
│   │       ├── sameSet.ts          # 許可・割り当ての区画で共通の Model（2つの集まりが同じか。チェックを変えたかの判定。refactor/8-shared で
│   │       │                       #   projectKnowledgeBases.ts（今の projectAssignments.ts）の sameIds・projectLlmModels.ts の sameNames を 1 つにした）
│   │       ├── FeatureCheckboxesView.tsx  # 有効な機能のチェックボックス（追加と詳細で使う）
│   │       ├── useRefreshAfterProjectChange.ts  # プロジェクト・メンバーを変えたあとに、関係するデータを最新にする（Presenter で共通に使うフック）
│   │       └── projectForm.ts      # この画面だけで使う Model（変えた項目の取り出し、確認の文言）
│   └── NotFoundPage.tsx            # 状態も処理もない画面（Page だけ）
└── styles/                     # variables.css（CSS 変数。03 の「4.」）・global.css（global/ の下のファイルを順に @import するだけ）
    └── global/                 # 全体のスタイルを、元の続いた範囲で分けたもの（base・layout・controls・auth・header-menus・
                                #   tables-dialogs・admin・conversation・images・sound-voice・admin-lists・image-libraries・
                                #   image-search・model3d。この文書の「12.」の①。読み込む順を変えない）
```

- `frontend/public/favicon.svg`：ファビコン（ロゴと同じ絵柄。03 の「4.」。`feature/8-design-base`）

- `pages/` と `components/` の下のフォルダ名は、英小文字とハイフン（例：`password-change`）。ファイル名は、コンポーネントが PascalCase、フック・関数が camelCase
- `services/` は機能ごとにフォルダを分ける（`services/auth/`、`services/projects/`、`services/admin/` など）
- その画面だけで使う Model は画面のフォルダに置き、2つ以上の画面で使うようになったら `services/` へ移す
- `contexts/` のコンポーネントから、AuthContext のフック（`useAuth`）も書き出す。そのファイルだけ、ESLint の `react-refresh/only-export-components` を無効にしてよい（今と同じ）
- ダイアログは、開いている間だけ描画する部品（`XxxDialog.tsx`）にし、画面と同じ形（Presenter・View）で作る。閉じると入力は捨てられる
- 詳細の画面（`UserDetailPage`・`ProjectDetailPage`）は、アドレスの ID ごとに作り直す（`key`）。ほかのユーザー・プロジェクトへ移ったときに入力が残らないようにするため

## 4. 依存の向き

| から \ へ | pages・components の View | Presenter | contexts | services | api |
|---|---|---|---|---|---|
| Page | ◯ | ◯ | × | × | × |
| View | ◯（ほかの View・共通の部品） | × | × | 型だけ | × |
| Presenter | × | × | ◯ | ◯ | × |
| contexts | × | × | ◯ | ◯ | × |
| services | × | × | × | ◯ | ◯ |

- 複数の Presenter で共通に使うフック（例：`pages/admin/projects/useRefreshAfterProjectChange.ts`）は、Presenter と同じ扱いにする（contexts・services を使ってよい）。View を返さず、JSX も返さない。表の「Presenter → Presenter ×」は、ある画面の Presenter が別の画面の Presenter を呼ばないという意味で、共通のフックを使うことは妨げない
- Presenter は `api/client.ts` を直接使わず、`services/` の関数を通す（`ApiError` の型の判定だけは使ってよい）
- 画面の Model（`loginMessages.ts` など）は `services/` と同じ扱いで、`services/`・`api/` を使ってよい（エラーの文言を決めるための `ApiError` の判定など）。React には依存しない
- contexts も `api/client.ts` を直接使わない。401 の判定と、期限切れの処理の登録は `services/auth/authApi.ts` の `isUnauthorizedError`・`onSessionExpired` を使う
- Presenter が View に渡す値の型（`XxxViewProps`）は View のファイルで定義し、Presenter はそれを型だけ import する（`import type`）
- `services/` は React・React Router を import しない
- 画面の土台（`layouts/`）は、画面（`pages/`）を import しない。土台に差し込む部品（チャット・RAG の画面の右のカラムの会話の一覧など）は `components/` に置く（`refactor/3` で、`feature/3-chat` の例外をなくした。2026-11-19）

## 5. テスト

| 対象 | 書き方 | 確かめること |
|---|---|---|
| View | props を渡して描画する（`fetch` の差し替えは不要） | 表示（エラー、送信中、ボタンを押せるか）と、操作で props の関数が呼ばれること |
| Presenter | `renderHook` で動かす。`services/` の関数は `vi.mock` で差し替える | 状態の変化、Model の呼び出し、移る先 |
| Model（services、画面の Model） | 普通の関数として呼ぶ | 入力と結果 |
| 画面全体 | 今と同じく、`App` を描画し `fetch` を差し替える | 主要な流れだけ（ログインしていないときにログイン画面へ移る、ログインして戻る、期限切れ、ログアウト） |

- テストは `tests/` の下に、`src/` と同じフォルダ構成で置く（例：`tests/pages/login/LoginView.test.tsx`）
- 複数のテストで使う準備・取り出しの関数は `tests/helpers/` に置く。フェーズ8で足したもの（`refactor/8-design`）：
  - `icons.ts`：要素の中のアイコンの名前を並びの順に取り出す `iconNames`（「8.」の「アイコン」のとおり `data-icon` で確かめる）
  - `clock.ts`：今の日時（`Date` だけ）を固定する `fixNow`・`restoreNow` と、日時のブラウザのタイムゾーンでの時刻（「14:02」）を作る `localTime`（会話の履歴の日付の分け方のテスト。17 の「4.」）
- 画面全体のテストで確かめていた細かい表示（エラーの文言など）は、View と Presenter のテストに移し、画面全体のテストは主要な流れだけにする

## 6. ESLint での確認

`eslint.config.js` の `no-restricted-imports` で、次を禁止する（`import type` は除く）。

| 対象のファイル | 禁止する import |
|---|---|
| `**/*View.tsx`、`components/ui/**`、`components/Header.tsx`、`components/Sidebar.tsx`、`components/LazyPage.tsx`（画面ごとの読み込み。`feature/12-route-code-split` で追加）、`components/model3d-viewer/**`（3D 表示。`feature/9-model3d-screen` で追加。three.js を使う `model3dScene.ts` も含む。three は禁止の対象ではない） | `services/`・`contexts/`・`api/` |
| `services/**` | `react`・`react-router`・`contexts/` |
| `layouts/**` | `pages/`（`refactor/3` で追加） |

- 同じルールを複数の設定で指定すると、後の設定だけが効く。そのため `layouts/` の View（`*View.tsx`）は、View の禁止と `layouts/` の禁止をまとめて1つの設定で指定する

## 7. 今のコードの移し方（`feature/2-frontend-mvp`）

| 今 | 移す先 |
|---|---|
| `api/auth.ts` | `services/auth/authApi.ts`・`services/auth/types.ts` |
| `api/health.ts` | `services/health/healthApi.ts`・`services/health/types.ts` |
| `auth/AuthContext.tsx`・`auth/RequireAuth.tsx` | `contexts/` |
| `auth/redirectPath.ts` | `services/auth/redirectPath.ts` |
| `pages/LoginPage.tsx` | `pages/login/`（Page・Presenter・View・Model に分ける） |
| `pages/PasswordChangePage.tsx` | `pages/password-change/`（同上） |
| `pages/HomePage.tsx` | `pages/home/`（同上） |
| `components/UserMenu.tsx` | `components/user-menu/`（同上） |

- 動作は変えない。移す前後で、画面の表示と動きが同じであること
- 今のテストは、「5.」の分け方に書き直す。画面全体のテストで確かめていた内容が、どこかのテストで確かめられているようにする
- 完了の条件：Vitest・ESLint（「6.」のルールを含む）・Prettier・型チェックが通り、ブラウザでログイン・パスワードの変更・ログアウトが今と同じに動く

## 8. データの取得・API の型・画面のアドレス・UI 部品・フォーム

2026-11-14 に決定。

### 追加するライブラリ

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| サーバーのデータの取得とキャッシュ | @tanstack/react-query | 5.107.1 | React 19 に対応。入れるのは `feature/2-user-project`（最初の一覧の画面を作るとき） |
| API の型の自動作成 | @hey-api/openapi-ts | 0.99.0 | 開発時だけ使う（devDependencies）。TypeScript 6 に対応 |

- 候補だった openapi-typescript（7.13.0）は、TypeScript 5 にしか対応していない（peerDependencies が `typescript ^5.x`）ため使わない

### サーバーのデータ（TanStack Query）

- `useQuery`・`useMutation` は Presenter（区画のフックに分けた画面は、区画のフック。「2.」）の中で使う。API を呼ぶ関数は `services/` に置き、`useQuery` の `queryFn` に渡す
- 問い合わせのキー（queryKey）は、機能ごとに `services/<機能>/queryKeys.ts` にまとめる（変更のあとに、一覧を取り直す指定で使うため）。React に依存しない値なので `services/` に置ける
- ログイン状態（AuthContext）は、今の作りのまま（TanStack Query に移さない）

### API の型（@hey-api/openapi-ts）

- backend の `/api/openapi.json` から、型だけを作る（API を呼ぶ関数は作らせない。今の `api/client.ts` と `services/` の関数を使う）
- 作った型は `src/api/generated/types.gen.ts` に置き、Git に含める。手で直さない
- `services/<機能>/types.ts` は、作った型を、画面で使う名前で書き出す（例：`export type { MeResponse } from '../../api/generated/types.gen'`）。View・Presenter は `services/` の型を使い、作った型のファイルを直接 import しない
- backend の API を変えたら、`docker compose exec frontend npm run generate:api` で作り直し、一緒にコミットする（backend のコンテナが動いている必要がある）
- 作った型の名前は、backend の Pydantic の型の名前になる（例：`MeResponse`、`LoginRequest`、`HealthResponse`）。backend の API には、必ず `response_model`（またはレスポンスの型）を付ける（付けないと型が作られないため）

### 画面のアドレス

- 選んでいるプロジェクトは、画面のアドレスに入れる（例：`/projects/1/chat`）。Presenter は `useParams` でプロジェクトの ID を読む
- 詳しいルーティングは `11_screen_user_project.md` の「1.」

### 共通の UI 部品

- `components/ui/` に作り、View はこれを使う。デザインを決めたときに、直す場所を1か所にするため
- 表示だけの部品なので View の決まり（「2.」）に従う。props は HTML の属性をそのまま渡せる形にする（例：`ButtonProps` は `button` の属性を受け取る）
- この作業（`feature/2-frontend-mvp`）で作るもの：今の画面で使っているもの
  - `Button`（主ボタン・通常のボタン。フェーズ8で控えめなボタン `ghost`・削除のボタン `danger` を足した）
    - `icon`（アイコンの名前。`refactor/8-design` で足した）を渡すと、文言の前にアイコン（`Icon`）を出す。ボタンの中にアイコンと文言を並べるときは、`<Icon />` を中に書かずにこれを使う。ボタンの形のリンク（`Link` に `button` のクラスを付けたもの）は、今と同じく中に `<Icon />` を書く
  - `TextField`（ラベル付きの入力欄）
  - `Message`（エラー・お知らせ・成功のメッセージ。`role="alert"`・`role="status"` を付ける）
- `StatusText`（状態の文字。`tone`（`warning`・`success`・`danger`・`null`）で `text-warning` などのクラスを付ける。`feature/8-design-adjust` で足した）。色の種類の型 `StatusTone` は `services/text/statusTone.ts` に置き、画面の Model が状態から色を決める（View は型だけ使う）
- `ReloadableError`（読み込みのエラーのメッセージと「再読み込み」のボタン。`refactor/8-shared` で、同じ形の 7 か所から共通にした）と `LoadingText`（「読み込み中…」。同じく 9 か所から共通にした）、`ImagePreviewDialog`（元の画像のダイアログ。同じく 3 か所から共通にした）、`ImageThumbnailButton`（サムネイルのボタン。同じく 3 か所から共通にした）、`SaveButton`（「保存する」。同じく 8 か所から共通にした）、`OptionalMessage`（あるときだけ出すメッセージ。同じく 11 か所から共通にした）
- 表（`Table`）・ダイアログ（`Dialog`）などは、管理画面を作る `feature/2-user-project` で作る
- UI のライブラリ（MUI など）は使わない（独自の見た目にするため。`03_ui_policy.md`）

### アイコン（フェーズ8。`feature/8-design-base`）

- 共通の UI 部品 `components/ui/Icon.tsx` を作る。props はアイコンの名前（`name`）と、塗りにするか（`filled`）
- 使うアイコンの SVG は `components/ui/icons.ts` で import し、名前と SVG のアドレスの対応にまとめる（`import chatUrl from '@material-symbols/svg-400/rounded/chat.svg'`）。ここに書いたアイコンだけがアプリに入る。`name` の型は、この対応のキー
  - 塗りの SVG（`<名前>-fill.svg`）は、塗りで出すアイコン（選んでいる左のメニューの項目）だけ import する。`filled` を付けられるのは、塗りもあるアイコン（型 `FilledIconName`）だけ。左のメニューの項目のアイコン（`SidebarItem` の `icon`）もこの型（`refactor/8-design`。使わない塗りの SVG をアプリに入れないため）
- 表示は `<span class="icon" aria-hidden="true">` に、CSS の `mask-image` で SVG の形を付け、背景を `currentColor` にする（周りの文字の色になる）。大きさは `1em` を基本にし、CSS で変える
- アイコンはいつも `aria-hidden`。読み上げ名は、アイコンを入れたボタン・リンクの文字か `aria-label` で付ける
- テスト（jsdom）では SVG は読み込まれない。アイコンの有無を確かめるときは、要素のクラス（`icon`）と `data-icon`（名前）で確かめる

### テーマ（フェーズ8。`feature/8-light-theme`）

- 仕様は `03_ui_policy.md` の「4.」の「明るいテーマ」、ユーザーメニューは `17_screen_layout.md` の「5.」
- Model `services/theme/themePreference.ts`：選択の型 `ThemePreference`（`system`・`dark`・`light`）、`localStorage` への保存と読み出し（使えないときは例外を出さず「暗い」）、選択と OS の設定から実際のテーマ（`dark`・`light`）を決める関数。React に依存しない
- `contexts/ThemeContext.tsx`：選択を状態に持ち、実際のテーマを `document.documentElement` の `data-theme` に付ける。「OS に合わせる」の間は `matchMedia('(prefers-color-scheme: light)')` の変化を聞く。フック `useTheme`（選択と、選択を変える関数）を書き出す（このファイルも `react-refresh/only-export-components` を無効にしてよい）。`App` の外側（`AuthProvider` と同じ所）に置く
- `index.html` の `<head>` の小さいスクリプト：画面を描く前に、覚えた選択から `data-theme` を付ける（一瞬だけ暗いテーマが出ないように）。保存の名前と決め方は `themePreference.ts` と同じにする（どちらかを変えたらもう一方も直す。テストで同じ結果になることを確かめる）
- ユーザーメニューの Presenter が `useTheme` を使い、View に選択と選ぶ関数を渡す

### フォーム

- ライブラリは使わない。入力値とエラーは Presenter の `useState` で持ち、入力の確認は画面の Model（普通の関数）で行う

### この作業（`feature/2-frontend-mvp`）の範囲

- 「7.」の移し替えに加えて、@hey-api/openapi-ts の導入（認証・ヘルスチェックの型を作った型に置き換える）と、上の3つの UI 部品を作る
- TanStack Query は入れない（`feature/2-user-project` で入れる）

## 9. フェーズ16（「利用できるナレッジ」「利用できる画像ライブラリ」の区画の共通化）

> ステータス：決定（2026-12-06）

プロジェクトの詳細の「利用できるナレッジ」（`13_screen_rag.md` の「2.」）と「利用できる画像ライブラリ」（`16_screen_image_search.md` の「3.」）の区画は、名前・文言・API を除くと同じ作りになっている（Presenter・View・Model がほぼ行ごとに同じ）。「利用できる画像生成モデル」「利用できる LoRA」の区画（`ProjectImageAllowanceSection`。`kind` で切り替える）と同じやり方で、1 つの区画にまとめる（`feature/16-assignment-section`）。**画面の見た目と動きは変えない**（リファクタリング）。

### まとめたあとのファイル（`pages/admin/projects/`）

| ファイル | 中身 |
|---|---|
| `projectAssignments.ts`（Model） | `AssignmentKind`（`'knowledgeBases' \| 'imageLibraries'`）、区画ごとの文言 `ASSIGNMENT_TEXTS`（見出し・見出しの id・チェックボックスの並びの見出し・ないときの文言・一覧へのリンク・機能が無効のときの注意・読み込めなかったときの名前 2 つ・チェックボックスの name の前につける文字列）、並べるものを作る `toAssignmentOptions`・ラベルの `assignmentOptionLabel`、区画に渡す値 `ProjectAssignmentSectionProps`（`kind`・`projectId`・`featureEnabled`） |
| `useProjectAssignmentPresenter.ts` | 区画ごとの API と問い合わせのキーを `kind` で選ぶ（`useProjectImageAllowancePresenter.ts` の `APIS` と同じ形）。中身は今の 2 つの Presenter と同じ |
| `ProjectAssignmentSectionView.tsx` | 文言を `texts` で受け取る（`ProjectImageAllowanceSectionView.tsx` と同じ形）。チェックボックスの並びは `items` |
| `ProjectAssignmentSection.tsx` | Presenter と View をつなぐ |

- 消すファイル：`projectKnowledgeBases.ts`・`useProjectKnowledgeBasesPresenter.ts`・`ProjectKnowledgeBasesSection.tsx`・`ProjectKnowledgeBasesSectionView.tsx` と、画像ライブラリの同じ 4 つ
- 詳細の Presenter（`useProjectDetailPresenter.ts`）が渡す値は `{ projectId, featureEnabled }` にする（ナレッジは `features.rag`、画像ライブラリは `features.image_search`）。Page は `<ProjectAssignmentSection kind="knowledgeBases" … />` のように `kind` を付けて置く
- 「利用できる LLM」の区画はまとめない（名前で選ぶ・Ollama に接続できないときの扱いがあり、作りが違うため）

### 変えないこと

- 見出し・文言・注意・一覧へのリンク・チェックボックスの `name`（`knowledge_base_<id>`・`image_library_<id>`）・見出しの id
- 取得・保存の API、問い合わせのキー、保存のあとに取り直すもの・消すキャッシュ、400・409 のときの取り直し、読み込めなかったときの文言

### テスト

- 今の 2 つずつのテスト（Model・Presenter・View）を、まとめたファイルのテスト（`projectAssignments.test.ts`・`useProjectAssignmentPresenter.test.ts`・`ProjectAssignmentSectionView.test.tsx`）に移す。確かめる内容は減らさず、Presenter は 2 つの `kind` それぞれで今のテストを流す（API・問い合わせのキー・文言の取り違えを見つけるため）
- 読み込めなかったときの文言（割り当て・一覧の 2 つ）を、kind ごとに確かめるテストを足す（移す前はなかった。レビューの指摘で追加）
- `AppProjectImageLibraries.test.tsx` など、画面を通したテストはそのまま通る

## 10. フェーズ17（ナレッジの文書・画像ライブラリの画像の処理の状態の共通化）

> ステータス：決定（2026-12-06）

ナレッジの文書（`13_screen_rag.md` の「2.」の「文書の表」）と画像ライブラリの画像（`16_screen_image_search.md` の「3.」の「画像の一覧」）は、裏の作業者が処理する状態の値（`pending`・`processing`・`ready`・`error`）が同じで、状態の判定・文字の色・表示の文言・一覧を取り直す間隔が、それぞれの Model に同じ形で書かれている。これを 1 つの Model にまとめる（`feature/17-processing-status`）。**画面の見た目と動きは変えない**（リファクタリング。読み込みのエラーの間も取り直し続けることも今のまま。ユーザーの判断）。

### まとめる先：`services/admin/processingStatus.ts`（Model）

| 中身 | 今の置き場所 |
|---|---|
| `ProcessingStatus`（`'pending' \| 'processing' \| 'ready' \| 'error'`）。文書・画像の状態の型（`KnowledgeDocumentStatus`・`LibraryImageStatus`）と同じであることを型で確かめる | `services/admin/types.ts` の 2 つの型（そのまま残す） |
| `PROCESSING_POLL_INTERVAL_MS`（3000） | `knowledgeDocuments.ts` の `DOCUMENTS_POLL_INTERVAL_MS`、`libraryImages.ts` の `LIBRARY_IMAGES_POLL_INTERVAL_MS` |
| `hasInProgressItems(items)`（待機中・処理中が 1 つでもあるか） | `hasInProgressDocuments`・`hasInProgressImages` |
| `processingRefetchInterval(data)`（TanStack Query の `refetchInterval` に渡す値。待機中・処理中があれば 3 秒、なければ止める） | 2 つの Presenter の `refetchInterval` の式 |
| `processingStatusLabel(status)`（待機中・処理中・完了・エラー） | `services/admin/format.ts` の `documentStatusLabel`、`libraryImages.ts` の `STATUS_LABELS` |
| `PROCESSING_STATUS_TONES`（待機中・処理中は warning、完了は success、エラーは danger） | 2 つの Model の `STATUS_TONES` |

- 画面ごとの違いはそれぞれの Model に残す：画像の一覧は `ready` のときに状態の文字と色を出さない（`null`）、文書の表はチャンク数を完了のときだけ出す
- 登録中の取り直しの最短の間隔 `UPLOAD_REFRESH_INTERVAL_MS`（`services/admin/imageUpload.ts`）は、今は「画像の一覧の取り直しの間隔と同じ値」として 3000 を書いている。`PROCESSING_POLL_INTERVAL_MS` を使う形にする（値は同じ）
- 消すもの：`documentStatusLabel`、`DOCUMENTS_POLL_INTERVAL_MS`・`LIBRARY_IMAGES_POLL_INTERVAL_MS`、`hasInProgressDocuments`・`hasInProgressImages`
- 生成のジョブ（画像生成・効果音・ボイス）の状態は、値が違い、すでに `services/generations/generationStatus.ts` にまとまっているので対象にしない

### テスト

- `tests/services/admin/processingStatus.test.ts` を作り、今の `knowledgeDocuments.test.ts`・`libraryImages.test.ts` の待機中・処理中の判定、`format.test.ts` の `documentStatusLabel` のテストを移す。`processingRefetchInterval` と色のテストを足す
- 文書の行・画像の 1 枚分を作る関数のテスト（文言・色・`ready` で出さないこと）はそのまま通る

## 11. フェーズ18（画像生成・効果音・ボイスの生成の一覧の共通化）

> ステータス：決定（2026-12-06）

画像生成（`14_screen_image.md` の「3.」）・効果音（`19_screen_sound.md` の「3.」）・ボイス（`1A_screen_voice.md` の「3.」）の「生成の一覧」は、作りが同じで、3 つの画面に同じ形のコードがある（フェーズ11 のリファクタリングで見送ったもの）。次の 3 つをまとめる。**画面の見た目と動きは変えない**（リファクタリング）。今の各画面のテスト（`*View.test.tsx`・`use*Presenter.test.ts`・`*GenerationList.test.ts`）は、まとめたあとも中身を変えずに通ること（動きが変わっていないことの確かめ）。

### ① 送信のエラーの扱い（`feature/18-generation-list-view`）

`services/generations/createError.ts`（Model）に、3 つの `toCreateErrorAction` の共通の部分を置く。

| 応答 | 3 画面で共通の扱い |
|---|---|
| 接続できない（`ApiError` でない） | 「生成を始められませんでした（サーバーに接続できませんでした）」 |
| 401 | 文言なし（ログイン画面へ移る） |
| 403 | API の文言（なければなし）。プロジェクトを取り直す |
| 画面ごとに決めた状態（下の表） | API の文言（なければ「生成を始められませんでした（状態）」） |
| それ以外 | 「生成を始められませんでした（状態）」 |

| 画面 | API の文言を出す状態 | プロジェクトを取り直す状態（403 のほか） | そのほか |
|---|---|---|---|
| 画像生成 | 400・409 | 400 | なし |
| 効果音 | 409 | なし | なし |
| ボイス | 400・409・503 | なし | 400 のとき声の一覧を取り直す（`refetchVoices`） |

- 共通の関数：`toCreateErrorActionWith(error, rules)`（`rules` は上の表の 2 列）。各画面の `toCreateErrorAction` は、これを呼ぶ形にして残す（名前と返す値は変えない）

### ② 一覧の View（`feature/18-generation-list-view`）

`components/generations/GenerationListView.tsx` に、3 つの一覧の View の共通の部分を置く。

- 共通の部分：区画（見出し「生成の一覧」）、一覧の上のエラー、読み込み中・エラー（再読み込み）・空の文言、リスト、1 件の見出し（状態・日時）、「取り消す」「同じ設定で入力」「削除」、削除の確認のダイアログ。一覧の取得の状態の型 `GenerationListStatus` も、ここに 1 つだけ置く
- 画面ごとに渡すもの：クラス名の前置き（`image`・`sound`・`voice`。今のクラス名 `image-generation__status` などをそのまま作る）と、1 件の中身を描く関数（日時の後ろに足すもの（ボイスの音の長さ）、本文（画像の並び・説明・設定の要約・音）、「取り消す」の後ろに足すボタン（音のダウンロード））
- 効果音とボイスで同じ音の再生とダウンロードは、`components/generations/GenerationAudioView.tsx` にまとめる
- 各画面の `*GenerationListView.tsx` は、共通の View に前置きと中身を渡すだけの薄い部品として残す（props の型は変えない。Presenter と各画面の View は変えない）

### ③ Presenter の一覧の部分（`feature/18-generation-list-presenter`。①② のあと）

`components/generations/useGenerationList.ts`（フック）に、3 つの Presenter の一覧の部分を置く。

- フックが持つもの：生成の一覧の取得（待ち・生成中の間 2 秒ごと）、経過時間の数え直し、取り消し・削除の送信（送ったプロジェクトの ID で取り直す。プロジェクトを切り替えたら送っている途中の送信から外す）、一覧の上のエラー、削除の確認のダイアログ、押せない生成（`busyId`）、取得の状態、一覧の View に渡す値
- 画面ごとに渡すもの：問い合わせのキー・一覧の取得・取り消し・削除の API、1 件を作る関数、空の文言・削除の確認の文言、「同じ設定で入力」を押したときの処理（入力欄に写すのは各画面の Presenter）
- 各画面の Presenter に残すもの：入力欄、送信（作成）、403 で取り直す処理（ボイスは声の一覧の 403 もあるため）、声・モデルなど画面ごとの取得
- 一覧の上のエラーと削除の確認の状態は、今は各画面の画面の状態（`ui`）の一部。フックに移し、プロジェクトを切り替えたら捨てる（今と同じ）

### テスト

- ①：`tests/services/generations/createError.test.ts`（表のとおりになるか）。各画面の `*GenerationList.test.ts` の `toCreateErrorAction` のテストはそのまま通る
- ②：今の各画面の `*View.test.tsx` がそのまま通る（クラス名・文言・ボタン）。共通の View は、それらのテストで確かめる
- ③：今の各画面の `use*Presenter.test.ts` がそのまま通る。フックだけのテスト `tests/components/generations/useGenerationList.test.ts`（画面から渡す値の使い方と、プロジェクトを切り替えたときに一覧の上のエラー・削除の確認を捨てること）も足す

## 12. フェーズ19（長いファイルの分割）

> ステータス：決定（2026-12-07）

長いファイルを、動き・見た目を変えずに分ける。backend の分は `04_backend_base.md` の「20.」。

### ① `styles/global.css`（2038 行。`feature/19-css-split`）

- 今の見出しのコメントで区切り、`styles/global/` の下の 14 のファイルに分ける。`global.css` は、それらを `@import` で同じ順に並べるだけのファイルにする（`main.tsx` は変えない。Vite が 1 つにまとめる）
- **規則の順は変えない**（同じ強さのセレクタは後に書いたものが勝つため）。そのため、ファイルは元の続いた範囲で切る（離れた場所にある似た規則は、まとめない）

| ファイル | 元の行 | 中身 |
|---|---|---|
| `base.css` | 1〜135 | 全体の基本、背景、見出し、コード、動きを減らす設定、アイコン、すりガラスのパネル・カード |
| `layout.css` | 136〜304 | 画面の土台、右のカラム、ヘッダー、ロゴ、サイドバー、メニュー・会話の一覧の項目、トップ画面の状態 |
| `controls.css` | 305〜507 | メッセージ、読み込み中の表示、フォームの共通部品、入力欄、ボタン |
| `auth.css` | 508〜546 | ログイン画面、パスワードの変更画面 |
| `header-menus.css` | 547〜741 | ヘッダーのメニューを開くボタン、ユーザーメニュー（テーマ）、プロジェクトの切り替え |
| `tables-dialogs.css` | 742〜911 | 入力欄のエラーと補足・fieldset・チェックボックス、押せない選択肢、表、ダイアログ、手でコピーするダイアログ |
| `admin.css` | 912〜942 | 管理画面、表の「操作」の列、文書の登録の結果 |
| `conversation.css` | 943〜1291 | 会話の一覧、チャット・RAG の画面、根拠、入力欄。最後に、読み上げだけに残す文字（`.visually-hidden`。会話の画面のほか、`FieldLabel.tsx`・3D モデルの一覧でも使う共通の部品。`controls.css` の `.form-field__label` より後に置く必要があるので、ここから動かさない） |
| `images.css` | 1292〜1445 | 画像生成・画像検索・画像ライブラリ・3D モデル・効果音・ボイスの画面で共通の外側、入力のまとまり（画像生成・画像検索・効果音・ボイス）、生成の一覧・結果の見出し（画像・効果音・ボイスで共通） |
| `sound-voice.css` | 1446〜1510 | 効果音・ボイスの画面だけの部品（例のボタン、日本語の注意、文章の説明と文字数など） |
| `admin-lists.css` | 1511〜1531 | 表の上の注記、一覧の絞り込み、「さらに読み込む」 |
| `image-libraries.css` | 1532〜1661 | 画像ライブラリの画像の一覧（画像検索の結果と共通）、サムネイル、元の画像のダイアログ、画像の追加のダイアログ |
| `image-search.css` | 1662〜1785 | 画像検索の画面、画像ライブラリの画面（一般ユーザー） |
| `model3d.css` | 1786〜2038 | 3D モデルの画面 |

- 「元の行」は、ファイルの間の区切りの空行を含めた範囲（区切りの空行はファイルに入れない）
- 中身のコメントは変えない。コメントの「上の『すりガラスのカード』」などは、分ける前の `global.css` の中での位置を指す（今は前のファイルにある）
- 確かめ方：14 のファイルを、空行 1 つをはさんで順につなぐと、元の `global.css` とバイト単位で同じになる。`npm run build` で作った CSS が、分ける前と同じになる

### ② `components/conversation/useConversationScreen.ts`（430 行。`feature/19-conversation-send`）

- 送信の部分（作成中のやり取りの状態、通信中の送信、ほかの会話・画面へ移ったら通信を切る処理、会話の作成とアドレスの置き換え、ストリームの読み込み、停止、取り直し）を、`components/conversation/useConversationSend.ts`（フック）に分ける（「2.」の区画のフックと同じ考え方）
- `useConversationScreen.ts` に残すもの：アドレスと画面の状態（入力・選んだモデル・エラー・ダイアログ）、会話の取得、403 の取り直し、削除、送れるかの判定、View に渡す値
- 2 つの間で渡すもの：`useConversationScreen` は、プロジェクト・種類の API・会話の作成に使う値・アドレスの会話・置き換えを待っている会話と、画面の状態を変える関数（`callbacks`）を渡す。`useConversationSend` は、表示する作成中のやり取り（`currentLive`）・生成中か（`generating`）・送信から取り直しまでの間か（`busy`）・`send(content, model)`・`stop` を返す。`busy` は `canSend` の判定に使うので、`useConversationSend` を先に呼ぶ
- `callbacks`（どれも今の `send` の中の処理と同じ）

| 関数 | すること |
|---|---|
| `onSendStart` | 送り始めに、入力欄を空にし、送信のエラー・応答の下の文言・メインの上のエラーの 3 つを消す |
| `restoreInput(content)` | 入力欄が空なら、送った内容を戻す（送信に失敗した・応答が始まる前に停止したとき） |
| `showSendError(message)` | 入力欄の上に送信のエラーを出す |
| `showStreamNotice(notice)` | 応答の下に文言を出す（error の行の detail、受信が途切れたとき） |
| `waitNavigation(id)` | 新しい会話で作った会話へのアドレスの置き換えを待つ（`pendingNavId` を設定する） |
| `markMissing(id)` | 送り先の会話が見つからなかった（404） |

- 送れるかの判定（`canSend`）は今と同じく `useConversationScreen` が行い、`send` を呼ぶ前に確かめる
- 確かめ方：今の `tests/pages/chat/useChatPresenter.test.ts`・`tests/pages/rag/useRagPresenter.test.ts` などの会話の画面のテストが、中身を変えずに通る
