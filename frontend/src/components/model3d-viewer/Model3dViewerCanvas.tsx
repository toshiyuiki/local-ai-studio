import { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import LoadingText from '../ui/LoadingText';
import Message from '../ui/Message';
import { mountModel3dScene, type Model3dScene } from './model3dScene';
import { VIEWER_FAILED_MESSAGE, type Model3dViewerProps } from './model3dViewerProps';

/** 読み込みの結果（どの GLB の結果か） */
type LoadResult = { url: string; status: 'ready' | 'failed' };

// 3D 表示の本体（three.js を使う。Model3dViewer が React.lazy で読み込む）。
// 表示だけの部品（View と同じ扱い）。three.js の部分は model3dScene.ts
export default function Model3dViewerCanvas({ glbUrl, label }: Model3dViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Model3dScene | null>(null);
  const [result, setResult] = useState<LoadResult | null>(null);
  // 別の GLB に変わったら、結果が出るまで読み込み中とする
  const status = result?.url === glbUrl ? result.status : 'loading';

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let active = true;
    const scene = mountModel3dScene(container, glbUrl);
    sceneRef.current = scene;
    scene.ready.then(
      () => {
        if (active) setResult({ url: glbUrl, status: 'ready' });
      },
      () => {
        if (active) setResult({ url: glbUrl, status: 'failed' });
      },
    );
    return () => {
      active = false;
      sceneRef.current = null;
      scene.dispose();
    };
  }, [glbUrl]);

  return (
    <div className="model3d-viewer">
      <div
        ref={containerRef}
        className="model3d-viewer__stage"
        role="img"
        aria-label={label}
        hidden={status === 'failed'}
      />
      {status === 'loading' && <LoadingText className="model3d-viewer__status" />}
      {status === 'failed' && (
        <Message kind="error" className="model3d-viewer__status">
          {VIEWER_FAILED_MESSAGE}
        </Message>
      )}
      <div className="model3d-viewer__actions">
        <Button
          variant="ghost"
          icon="restart_alt"
          disabled={status !== 'ready'}
          onClick={() => sceneRef.current?.resetView()}
        >
          向きを戻す
        </Button>
      </div>
    </div>
  );
}
