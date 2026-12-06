import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import LoadingText from './ui/LoadingText';
import ReloadableError from './ui/ReloadableError';

// 画面ごとの読み込み（05_frontend_base.md の「4.」の「画面ごとの読み込み」。フェーズ12）。
// 画面（Page）を、開いたときに読み込む。読み込んでいる間・読み込めないときの表示は、画面の場所（レイアウトの中）に出す

/** 画面のファイルを読み込めないときの文言 */
export const PAGE_LOAD_FAILED_MESSAGE = '画面を読み込めませんでした';

type BoundaryState = { failed: boolean };

/**
 * 画面のファイルを読み込めない（アプリを更新してファイルの名前が変わった、サーバーに届かない）ときに、失敗の表示を出す。
 * 画面を描くときの予期しないエラーも、同じ表示にする（受け止めないとアプリ全体が白くなるため）
 */
class PageLoadErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <ReloadableError
          className="page-status"
          message={PAGE_LOAD_FAILED_MESSAGE}
          // ページ全体を読み込み直す（新しいファイルの名前を取り直すため）
          onReload={() => window.location.reload()}
        />
      );
    }
    return this.props.children;
  }
}

/**
 * 開いたときに読み込む画面の部品を作る（App.tsx のルートの定義で、モジュールの最上位で呼ぶ）。
 * ほかの画面へ移ると部品ごと作り直されるので、失敗の表示は捨てられる。同じ画面に戻ったときは、
 * React.lazy が失敗を覚えているため失敗の表示のまま（「再読み込み」でページ全体を読み込み直して直す）
 * @param load 画面のファイルの動的な import（`() => import('./pages/chat/ChatPage')`）
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>): ComponentType {
  const Page = lazy(load);
  return function LazyPage() {
    return (
      <PageLoadErrorBoundary>
        <Suspense fallback={<LoadingText className="page-status" />}>
          <Page />
        </Suspense>
      </PageLoadErrorBoundary>
    );
  };
}
