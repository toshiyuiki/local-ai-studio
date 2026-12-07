# 09. フロントエンドの共通化と分割

`06_frontend_architecture.md`（フロントエンドのアーキテクチャ）のあとに、フェーズ16 以降で決めた整理（共通化・ファイルの分割・クラス名の付け方・ほかのタブのテーマの反映など、画面の見た目と動きを変えないもの、または小さな動きの足し）。前は 06 の「9.」〜「12.」だった（フェーズ20 の `feature/20-spec-split` で分けた。番号は 8 を引いた）。

## 1. フェーズ16（「利用できるナレッジ」「利用できる画像ライブラリ」の区画の共通化）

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

## 2. フェーズ17（ナレッジの文書・画像ライブラリの画像の処理の状態の共通化）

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

## 3. フェーズ18（画像生成・効果音・ボイスの生成の一覧の共通化）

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
- 画面ごとに渡すもの：クラス名の前置き（`image`・`sound`・`voice`。今のクラス名 `image-generation__status` などをそのまま作る。フェーズ20 で前置きをやめ、共通のクラス名にした（「5.」））と、1 件の中身を描く関数（日時の後ろに足すもの（ボイスの音の長さ）、本文（画像の並び・説明・設定の要約・音）、「取り消す」の後ろに足すボタン（音のダウンロード））
- 効果音とボイスで同じ音の再生とダウンロードは、`components/generations/GenerationAudioView.tsx` にまとめる
- 各画面の `*GenerationListView.tsx` は、共通の View に前置きと中身を渡すだけの薄い部品として残す（フェーズ20 からは中身だけを渡す。props の型は変えない。Presenter と各画面の View は変えない）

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

## 4. フェーズ19（長いファイルの分割）

> ステータス：決定（2026-12-07）

長いファイルを、動き・見た目を変えずに分ける。backend の分は `08_backend_additions.md` の「12.」。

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

- 送信の部分（作成中のやり取りの状態、通信中の送信、ほかの会話・画面へ移ったら通信を切る処理、会話の作成とアドレスの置き換え、ストリームの読み込み、停止、取り直し）を、`components/conversation/useConversationSend.ts`（フック）に分ける（`06_frontend_architecture.md` の「2.」の区画のフックと同じ考え方）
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

## 5. フェーズ20（画像の画面のクラス名の付け方）

> ステータス：決定（2026-12-07）

画像生成・効果音・ボイスの画面は、同じ形の部品に画面ごとの前置き（`image-`・`sound-`・`voice-`）を付けたクラス名を使っている。このため CSS は、同じ規則のセレクタを 3 つずつ並べている（`refactor/8-shared` で見送った候補 3b）。共通の部品は共通のクラス名にする。**見た目と動きは変えない**（リファクタリング。`feature/20-class-names`）。

### クラス名

| 部品 | 今 | これから |
|---|---|---|
| 画面の外側（画像生成・効果音・ボイス・3D モデル・画像検索・画像ライブラリ） | `images-page`・`sound-page`・`voice-page`・`model3d-page`・`image-search`・`image-libraries` | `feature-page`（外側のクラスには、どの画面にも画面だけの規則がないので置き換える。中の部品の `image-search__form` などは今のまま） |
| ライセンスの説明（効果音・ボイス） | `sound-page__license`・`voice-page__license` | `feature-page__license` |
| 入力のまとまり | `image-form`・`sound-form`・`voice-form` | `generation-form` |
| 入力の行・下のボタン | `<前置き>-form__row`・`__actions` | `generation-form__row`・`__actions` |
| 生成の一覧の区画・見出し・リスト・上のエラー・空の文言 | `<前置き>-generations`・`__title`・`__list`・`__error`・`__empty` | `generation-list`・`__title`・`__list`・`__error`・`__empty` |
| 1 件・状態ごとの印 | `<前置き>-generation`・`--<状態>` | `generation`・`generation--<状態>` |
| 1 件の見出し・状態・日時・ボタン | `<前置き>-generation__header`・`__status`・`__date`・`__actions` | `generation__header`・`__status`・`__date`・`__actions` |
| 1 件の本文（画像・効果音の説明、ボイスの文章） | `image-generation__prompt`・`sound-generation__prompt`・`voice-generation__text` | `generation__text` |
| 1 件の設定の要約・音 | `<前置き>-generation__summary`・`__audio` | `generation__summary`・`generation__audio` |

- 前置きは、その画面にしかない部品だけに残す：`image-form__lora`、`image-generation__images`・`__image`、`sound-form__examples`・`__example`・`__warning`、`voice-form__text-info`・`__length`・`__number`・`__voices-error`
- 画像生成の、入力できないときの文言は `feature-page__unavailable` にする（外側の `images-page` がなくなったため。CSS の規則はない。フェーズ21 の `feature/21-leftover-cleanup` で直した。画像検索・画像ライブラリの `image-search__unavailable`・`image-libraries__unavailable` は、中の部品の名前なので今のまま）
- 画像生成の LoRA の行は `generation-form__row image-form__lora` にする（今の `image-form__row image-form__lora` と同じ形）
- 画像検索の入力（`image-search__form`・`__actions`）と結果の見出し（`image-search__results-title`）は、生成の画面ではないので今の名前のまま（CSS で `generation-form` と並べる）

### コード

- `components/generations/GenerationListView.tsx`：前置きの props（`classPrefix`）をなくし、上の共通のクラス名を書く
- 各画面の `*GenerationListView.tsx`（`pages/images`・`sound`・`voice`）：前置きを渡すのをやめ、本文・設定の要約のクラスを `generation__text`・`generation__summary` にする。効果音・ボイスが `GenerationAudioPlayer` に渡すクラスは `generation__audio`。props の型は変えない
- 入力欄の View（`ImageGenerationFormView.tsx`・`SoundFormView.tsx`・`VoiceFormView.tsx`）：`generation-form`・`__row`・`__actions` にする
- 画面の View（`ImagesView.tsx`・`SoundView.tsx`・`VoiceView.tsx`・`Model3dView.tsx`・`ImageSearchView.tsx`・`ImageLibrariesView.tsx`）：外側を `feature-page`、ライセンスの説明を `feature-page__license` にする
- CSS（`styles/global/base.css`・`images.css`・`sound-voice.css`）：3 つ並べていたセレクタを共通のクラス名 1 つにする。**規則の順とセレクタの強さは変えない**（同じ場所の規則のセレクタを書き換えるだけで、規則を動かさない）。このため共通のクラスは `images.css`・`sound-voice.css` に残り、そのことを各ファイルの先頭のコメントに書く（フェーズ21）
- `03_ui_policy.md`・各画面の仕様書にクラス名が書いてあれば合わせて直す。`06_frontend_architecture.md` の「3.」のディレクトリ構成の `GenerationListView.tsx` の説明も直す（この作業で直した）

### テスト

- クラス名を確かめている 3 か所（`ImagesView.test.tsx`・`SoundView.test.tsx`・`VoiceView.test.tsx` の `*-generation__status`）を `generation__status` にする。`StatusText.test.tsx` の `image-generation__status` は、渡したクラスが付くかを見るための例なので `generation__status` にそろえる
- そのほかのテストは中身を変えずに通る
- 確かめ方：`npm run build` で作った CSS の規則の数と宣言が、セレクタの名前を除いて変わらない。ブラウザで画像生成・効果音・ボイス・画像検索・画像ライブラリ・3D モデルの画面を開き、見た目が同じ

## 6. フェーズ20（ほかのタブでテーマを選び直したときの反映）

> ステータス：決定（2026-12-07）

今は、あるタブでテーマを選び直しても、開いているほかのタブのテーマは変わらない（読み込み直すと変わる）。ほかのタブで選び直したら、すぐに反映する（`feature/20-theme-sync`。仕様は `03_ui_policy.md` の「4.」の「明るいテーマ」にも書く）。

- `contexts/ThemeContext.tsx`：`window` の `storage` イベントを聞く。`event.key` が `THEME_STORAGE_KEY`（`local-ai-studio.theme`）のとき、または `event.key` が `null`（ほかのタブが localStorage をすべて消した）のときに、`loadThemePreference()` で選択を読み直して状態にする
  - 記憶が消された・値が正しくないときは、読み込みのときと同じく既定（暗い）になる
  - 保存はしない（選び直したタブが保存済みのため）。同じタブでは `storage` イベントは起きない
  - 聞き始めた直後に 1 回読み直す（最初に読んでから聞き始めるまでの間に選び直されても、取りこぼさないため。値が同じなら描き直さない。`feature/20-theme-sync` のレビューで足した）
  - `storageArea` は見ない（sessionStorage の変化でも読み直すが、読むのは localStorage なので結果は変わらない）
- 「OS に合わせる」に変わったら、今までどおり OS の設定の変化を聞く（今の `useEffect` が選択の変化で付け直す）
- テスト（`tests/contexts/ThemeContext.test.tsx`）：ほかのタブの選択（`storage` のイベント）で `data-theme` と選択が変わること、記憶が消されたら暗いになること、ほかの名前の変化では変わらないこと、画面を閉じたら聞くのをやめること

## 7. フェーズ22（前から見送っていたものの対応）

> ステータス：決定（2026-12-07）

### 「利用できる画像ライブラリ」の Presenter のテスト（フェーズ16 の見送り）

「1.」でまとめたとき、`tests/pages/admin/projects/useProjectAssignmentPresenter.test.ts` の画像ライブラリの kind のテストは、元の 4 件のままだった（409・取得中・空・元に戻すは、ナレッジの kind だけで確かめていた）。kind の取り違えを見つけるため、画像ライブラリの kind にも次のテストを足す。**コードは変えない**（`feature/22-leftover-fixes`）。

- 409 のときも、API のメッセージを出し、画像ライブラリの一覧と割り当てを取り直す（今の「400・409」のテストは 400 しか流していないので、名前を「400 のときは…」に直す）
- 画像ライブラリの一覧の取得中は、読み込み中と表示する
- 画像ライブラリが 1 つもないときは、空の並びを渡す
- チェックを元に戻したら、保存できない
