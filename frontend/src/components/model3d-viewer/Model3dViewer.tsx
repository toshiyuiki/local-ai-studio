import { Component, lazy, Suspense, type ReactNode } from 'react';
import LoadingText from '../ui/LoadingText';
import Message from '../ui/Message';
import { VIEWER_FAILED_MESSAGE, type Model3dViewerProps } from './model3dViewerProps';

// three.js を使う本体は、画面を開いたときだけ読み込む（ほかの画面の読み込みを重くしないため。18_screen_model3d.md の「4.」）
const Model3dViewerCanvas = lazy(() => import('./Model3dViewerCanvas'));

type BoundaryState = { failed: boolean };

/** 本体を読み込めない（部品のファイルを取れないなど）ときに、失敗の文言を出す */
class ViewerErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="model3d-viewer">
          <Message kind="error" className="model3d-viewer__status">
            {VIEWER_FAILED_MESSAGE}
          </Message>
        </div>
      );
    }
    return this.props.children;
  }
}

// 3D 表示（GLB をマウス・タッチで回す・ずらす・寄せる。18_screen_model3d.md の「3.」の「3D 表示」）。
// 表示だけの部品（View と同じ扱い）。WebGL を使えない環境（テストの jsdom など）では、失敗の文言を出す
export default function Model3dViewer(props: Model3dViewerProps) {
  return (
    // 別の GLB に変わったら、失敗の状態を捨てて、もう一度試す
    <ViewerErrorBoundary key={props.glbUrl}>
      <Suspense fallback={<LoadingText className="model3d-viewer__status" />}>
        <Model3dViewerCanvas {...props} />
      </Suspense>
    </ViewerErrorBoundary>
  );
}
