import Message from '../ui/Message';
import { VIEWER_FAILED_MESSAGE } from './model3dViewerProps';

// 3D 表示を出せない（WebGL を使えない・GLB を読めない・本体の部品を読み込めない）ときの文言の表示。
// Model3dViewer（本体を読み込めないとき）と Model3dViewerCanvas（WebGL・GLB の失敗）で共通
export default function Model3dViewerFailed() {
  return (
    <Message kind="error" className="model3d-viewer__status">
      {VIEWER_FAILED_MESSAGE}
    </Message>
  );
}
