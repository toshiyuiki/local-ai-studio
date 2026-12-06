# 05. フロントエンドの土台

> ステータス：決定（2026-11-13）

フェーズ2の最初の作業（`feature/2-frontend-base`）で作る、React のひな形の仕様。
ログイン画面や管理画面などの機能はこの作業の範囲外で、後続の作業（`feature/2-auth` 以降）で作る。

## 1. この作業の範囲

| 含める | 含めない |
|---|---|
| React + TypeScript + Vite のひな形とディレクトリ構成 | ログイン画面、ログイン状態の管理 |
| Docker 化（`frontend` サービスの追加） | プロジェクトの切り替え、管理画面 |
| 画面の土台（ヘッダー・サイドバー・メインの配置）とルーティング | デザインの決定（配色・フォントなど。`03_ui_policy.md` の「3. デザインで決める項目」） |
| backend への API の転送（プロキシ）と、API を呼ぶ共通処理 | |
| Vitest・ESLint・Prettier の設定と、最初のテスト | |

## 2. 使うもの・バージョン

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| ベースイメージ | `node` | `26.13.1-trixie-slim` | Node.js 26 は LTS |
| パッケージ管理 | npm | Node.js に付属 | `package-lock.json` で依存関係を固定する |
| UI | React / React DOM | 19.3.1 | |
| 言語 | TypeScript | 6.0.3 | 最新の 7.0 は typescript-eslint が未対応のため使わない |
| ビルド・開発サーバー | Vite | 8.3.8 | |
| React 用プラグイン | @vitejs/plugin-react | 6.3.0 | |
| ルーティング | React Router（`react-router`） | 8.5.1 | |
| テスト | Vitest | 5.1.0 | |
| テスト用の DOM | jsdom | 31.0.1 | |
| コンポーネントのテスト | @testing-library/react | 16.3.3 | `@testing-library/jest-dom` 7.0.1、`@testing-library/user-event` 14.6.10 も使う |
| 静的チェック | ESLint | 10.14.0 | `typescript-eslint` 8.72.2、`eslint-plugin-react-hooks` 7.1.1、`eslint-plugin-react-refresh` 0.5.7 |
| 整形 | Prettier | 3.10.1 | `eslint-config-prettier` 10.1.8 で ESLint と競合しないようにする |
| 型定義・設定用 | @types/react・@types/react-dom 19.3.0、@testing-library/dom 10.4.2、@eslint/js 10.0.1、globals 17.14.0 | ー | React の型定義、@testing-library/react が必要とするもの、ESLint の設定で使うもの |

- API のデータ取得・キャッシュのライブラリ（TanStack Query など）は、必要になった時点で検討する。この作業では `fetch` を包んだ共通関数だけを作る
- `npm audit` で moderate の警告が10件出るが、すべて開発時だけ使う ESLint・typescript-eslint の依存（minimatch）。`npm audit fix --force` は ESLint を 9 に下げてしまうため、対応しない。ESLint 側の更新で解消されたら、バージョンを上げる
- CSS は、ライブラリを使わず、CSS ファイルと CSS 変数（色・余白など）で書く。デザインが決まったら、CSS 変数の値を差し替える
  - デザインは 2026-11-27 に決めた（`03_ui_policy.md` の「4.」）。CSS 変数を役割の名前に置き換え、下の「フェーズ8で追加するもの」のフォント・アイコンを使う

### フェーズ8で追加するもの（デザイン。`feature/8-design-base`）

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| 日本語フォント | @fontsource-variable/noto-sans-jp | 5.3.1 | Noto Sans JP の可変フォント（太さを自由に変えられる）。文字の範囲ごとに分かれていて、画面に出た文字の分だけ読み込む。フォント名は `Noto Sans JP Variable` |
| 等幅フォント | @fontsource-variable/noto-sans-mono | 5.3.0 | コード・モデル名・日時など。フォント名は `Noto Sans Mono Variable` |
| アイコン | @material-symbols/svg-400 | 0.49.0 | Material Symbols の SVG（太さ 400）。`rounded/<名前>.svg`（線）と `rounded/<名前>-fill.svg`（塗り）を使う |

- どれも `dependencies` に入れ、ビルドしたアプリに含める（社外の CDN・Google Fonts から読み込まない。社内の閉じた環境でも表示できるようにするため）
- フォントは `main.tsx` で CSS を import する（`import '@fontsource-variable/noto-sans-jp'` など）
- アイコンの SVG を React の部品に変えるプラグイン（vite-plugin-svgr など）は使わない。SVG はファイルのアドレスとして import し、CSS の `mask-image` で表示する（`06_frontend_architecture.md` の「8.」の「アイコン」）
- フォント名（`Noto Sans JP Variable` など）は、入れたパッケージの CSS で確かめ、違っていたらこの表と 03 を直す（確かめた。表のとおり）
- `@material-symbols/svg-400` には、Google の公式のアイコン集にあるのに入っていないアイコンがある（`auto_awesome`・`expand_more`・`expand_less` など）。アイコンを足すときは、パッケージの `rounded/` にあるかを先に確かめる

### フェーズ9で追加するもの（3D モデル。`feature/9-model3d-screen`）

| 項目 | 採用 | バージョン | 補足 |
|---|---|---|---|
| 3D 表示 | three | 0.187.0 | GLB の読み込み（`GLTFLoader`）と、マウス・タッチの操作（`OrbitControls`）。`three/addons/...` から import する（`18_screen_model3d.md` の「4.」） |
| three の型定義 | @types/three | 0.187.0 | `devDependencies` |

- 版は 2026-12-03 に npm の最新の安定版（`latest`）を確かめて固定した（`@types/three` の `ts6.0` の版も 0.187.0）
- three は 3D モデルの画面を開いたときだけ読み込む（`React.lazy` と動的な `import`）。ビルドでは別のファイル（`Model3dViewerCanvas-*.js`、約 640kB、gzip で約 160kB）に分かれ、ほかの画面の読み込みは重くならない（ビルドで確かめた）

## 3. ディレクトリ構成

> 今のディレクトリ構成は `06_frontend_architecture.md` の「3.」を参照（`feature/2-frontend-mvp` で MVP の形に移し、`feature/2-user-project` でプロジェクト・管理画面を加えた）。下は土台を作った時点の構成で、`api/health.ts`・`HomePage.tsx`・`ComingSoonPage.tsx` は今はない

```
frontend/
├── Dockerfile
├── .dockerignore
├── .gitignore
├── package.json
├── package-lock.json
├── index.html
├── vite.config.ts        # 開発サーバー、プロキシ、Vitest の設定
├── tsconfig.json
├── eslint.config.js
├── .prettierrc
├── .prettierignore
├── src/
│   ├── main.tsx          # エントリーポイント
│   ├── App.tsx           # ルーティングの定義
│   ├── styles/
│   │   ├── variables.css # CSS 変数（色・余白・フォント）
│   │   └── global.css
│   ├── api/
│   │   ├── client.ts     # API を呼ぶ共通関数（/api 配下を呼ぶ、エラーの扱い）
│   │   └── health.ts     # /api/health の型と取得関数
│   ├── layouts/
│   │   └── AppLayout.tsx # ヘッダー・サイドバー・メインの配置
│   ├── components/
│   │   ├── Header.tsx
│   │   └── Sidebar.tsx
│   └── pages/
│       ├── HomePage.tsx      # 仮のトップ画面（backend の状態を表示する）
│       ├── ComingSoonPage.tsx # 「準備中」の画面（/chat・/images・/rag）
│       └── NotFoundPage.tsx
└── tests/
    ├── setup.ts          # jest-dom の読み込み
    ├── AppLayout.test.tsx
    └── HomePage.test.tsx
```

## 4. 画面の土台

> 下は土台を作った時点の内容。今の画面のアドレスは `11_screen_user_project.md` の「1.」を参照（`/` は最後に使ったプロジェクトへ移る画面、システムの状態は `/admin`、機能の画面は `/projects/{id}/chat` など）。ヘッダーのプロジェクトの切り替え・ユーザーメニューは `10_screen_auth.md`・`11_screen_user_project.md` で作った

`03_ui_policy.md` の「2. 画面の基本構成（案）」に沿って配置する。中身は仮のもので、各機能の作業で差し替える。

| 領域 | この作業で表示する内容 |
|---|---|
| ヘッダー | サービス名（仮に「ローカルAIスタジオ」）。プロジェクトの切り替えとユーザーメニューは、置き場所だけ用意する |
| サイドバー | 機能のメニュー（チャット・画像生成・RAG）。この作業ではリンクだけで、遷移先は「準備中」の画面 |
| メイン | ルーティングに応じた画面 |

### ルーティング

| パス | 画面 |
|---|---|
| `/` | 仮のトップ画面。`/api/health` を呼び、backend と DB の状態を表示する |
| `/chat`、`/images`、`/rag` | 「準備中」の画面 |
| 上記以外 | 「ページが見つかりません」の画面 |

- 画面のサイズは PC を前提にする（スマホ対応は `03_ui_policy.md` で未定のため、決まったら対応する）

### 画面ごとの読み込み（フェーズ12。`feature/12-route-code-split`、2026-12-06）

ビルドで「500kB を超えた」の警告が出ていた（本体の JS が 553kB。react-dom・react-router・TanStack Query と、全画面のコードが最初の読み込みに入っていた）。最初に読む量を減らすため、画面ごとに分けて読み込む。

- ログイン画面以外の画面（`pages/` の `XxxPage.tsx`）は、`React.lazy` と動的な `import` で、その画面を開いたときに読み込む。ログイン画面は、ログインしていない人が最初に開く画面のため、最初から読み込む。レイアウト（ヘッダー・サイドバー・管理のメニュー）も最初から読み込む
- 読み込んでいる間は、画面の場所（レイアウトの中）に「読み込み中…」（共通の `LoadingText`）を出す。ヘッダーとサイドバーは出したまま
- 読み込めない（アプリを更新してファイルの名前が変わった、サーバーに届かない）ときは、画面の場所に「画面を読み込めませんでした」と「再読み込み」（共通の `ReloadableError`）を出す。「再読み込み」は、ページ全体を読み込み直す（新しいファイルの名前を取り直すため）。ほかの画面へ移ったら、失敗の表示を捨てて、その画面を読み込む。同じ画面に戻ったときは、`React.lazy` が失敗を覚えているため失敗の表示のまま（「再読み込み」で直す）。画面を描くときの予期しないエラーも、同じ表示にする（受け止めないとアプリ全体が白くなるため。レビューで決めた）
- 分けて読み込む部品は `components/LazyPage.tsx` にまとめ、`App.tsx` のルートの定義で使う
- three.js（3D 表示の本体。約 640kB）は、もともと 3D モデルの画面を開いたときだけ読み込む（`18_screen_model3d.md` の「4.」）。three.js そのものの大きさで、これ以上は小さくできないため、`vite.config.ts` の警告の上限（`build.chunkSizeWarningLimit`）を 700kB に上げ、理由をコメントに書く
- テスト：App 全体を描くテスト（`renderApp`）は、画面を読み込み終えるのを `findBy`・`waitFor` で待つ。まとめて並列で動かすと、画面のファイルを初めて読み込むのに 1 秒（Testing Library の既定の待ち時間）を超えることがあるため、`tests/setup.ts` で待ち時間を 5 秒にする。vitest の 1 件ごとの上限（`testTimeout`）は、それより長い 15 秒にする（失敗したときに、Testing Library の DOM の中身を付けたエラーが出るように）
- 結果（実装のときに測った）：本体の JS は 553kB（gzip 156.5kB）から 280kB（gzip 87.1kB）になった。画面ごとのファイルは 1〜21kB

### トップ画面の表示

> `feature/2-user-project` で、この画面は管理画面のトップ（`/admin` の「システムの状態」）に移した（`11_screen_user_project.md` の「1.」）。表示の内容は下のまま

`/api/health` の結果に応じて、次のように表示する。

| 場合 | backend | DB | エラーのメッセージ |
|---|---|---|---|
| 正常（200） | 正常 | 正常 | なし |
| DB 異常（503、本文あり） | 異常 | 異常 | ステータス番号を表示 |
| 本文のないエラー（502 など） | 異常 | 不明 | ステータス番号を表示 |
| frontend の開発サーバーに接続できない（`fetch` 自体の失敗） | 異常 | 不明 | 「backend に接続できませんでした」 |

- backend が止まっているときは、Vite のプロキシが 502（本文なし）を返すため、3行目の表示になる

## 5. backend との接続

- 開発サーバー（Vite）のプロキシで、`/api` から始まるリクエストを backend（`http://backend:8000`）へ転送する
  - ブラウザからは frontend と同じアドレス（http://localhost:5173）で API を呼べるので、CORS の設定が不要になり、ログインに Cookie を使う場合も扱いやすい
- `src/api/client.ts` の共通関数
  - パスを受け取り、`/api` 配下を呼んで JSON を返す
  - HTTP ステータスがエラーのときは、ステータスとメッセージを持つエラーを投げる

## 6. Docker

### Dockerfile

- `npm ci` で依存関係をインストールする
- node_modules は匿名ボリュームに置くため、`--build` で作り直しても前のコンテナのものが引き継がれる。`package.json` を変えたときは `docker compose up -d --build -V frontend`（`-V` は匿名ボリュームを作り直す）で起動する
- 起動コマンド：`npm run dev -- --host 0.0.0.0`

### docker-compose.yml に追加する内容

```yaml
  frontend:
    build: ./frontend
    image: local-ai-studio/frontend:dev
    restart: unless-stopped
    environment:
      # Windows のフォルダをマウントすると変更の通知が届かないため、ポーリングで変更を検知する
      CHOKIDAR_USEPOLLING: "true"
    volumes:
      - ./frontend:/app
      # node_modules はコンテナ内のものを使う（ホストのフォルダで上書きしない）
      - /app/node_modules
    ports:
      - "${FRONTEND_PORT:-5173}:5173"
    depends_on:
      - backend
```

- Vite の設定でも、`server.watch.usePolling` を有効にする
- `.env.example` に `FRONTEND_PORT=5173` を追加する

## 7. テスト

- テストは `docker compose exec frontend npm test` で実行する（`vitest run`）
- この作業で書くテスト
  - レイアウトに、ヘッダー・サイドバーのメニュー・メインが表示される
  - トップ画面が、`/api/health` の結果（正常・エラー）に応じた表示をする（`fetch` を差し替えて確認する）

### 静的チェック

- `npm run lint`（ESLint）、`npm run format:check`（Prettier）、`npm run typecheck`（`tsc --noEmit`）が通ること

## 8. 完了の条件

1. `docker compose up -d --build` で frontend が起動し、http://localhost:5173 で画面の土台が表示される
2. トップ画面に、backend と DB の状態（正常）が表示される
3. サイドバーのメニューで画面を切り替えられる
4. Vitest・ESLint・Prettier・型チェックがすべて通る
5. ソースを変更すると、自動で画面に反映される
6. README.md に frontend の起動・テストの手順を追記する

## 9. backend の作業との関係

- トップ画面の動作確認には、backend の `/api/health`（`04_backend_base.md`）が必要。テストは `fetch` を差し替えるので、backend がなくても通る
- docker-compose.yml・`.env.example`・README.md・AGENTS.md は両方の作業で変更するため、後にマージする方で競合を解消する
