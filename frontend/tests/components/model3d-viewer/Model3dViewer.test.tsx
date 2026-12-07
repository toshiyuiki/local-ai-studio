import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Model3dViewer from '../../../src/components/model3d-viewer/Model3dViewer';
import { mountModel3dScene } from '../../../src/components/model3d-viewer/model3dScene';

// three.js の部分（model3dScene.ts）を差し替えて、読み込みの成功・失敗の表示だけを確かめる
// （描画は手動の動作確認で確かめる。18_screen_model3d.md の「5.」）
vi.mock('../../../src/components/model3d-viewer/model3dScene', () => ({
  mountModel3dScene: vi.fn(),
}));

function scene(ready: Promise<void>) {
  return { ready, resetView: vi.fn(), dispose: vi.fn() };
}

describe('Model3dViewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('読み込めないとき（WebGL を使えない・GLB を読めない）は「3D 表示を読み込めませんでした」を出す', async () => {
    vi.mocked(mountModel3dScene).mockImplementation(() =>
      scene(Promise.reject(new Error('no webgl'))),
    );

    render(
      <Model3dViewer glbUrl="/api/projects/1/model3d-items/12/glb" label="マグカップの 3D 表示" />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('3D 表示を読み込めませんでした');
    expect(screen.getByRole('button', { name: '向きを戻す' })).toBeDisabled();
    expect(mountModel3dScene).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      '/api/projects/1/model3d-items/12/glb',
    );
  });

  it('読み込めたら「向きを戻す」を押せる。押すと最初の向きに戻す。外すと捨てる', async () => {
    const loaded = scene(Promise.resolve());
    vi.mocked(mountModel3dScene).mockReturnValue(loaded);

    const { unmount } = render(
      <Model3dViewer glbUrl="/api/projects/1/model3d-items/12/glb" label="マグカップの 3D 表示" />,
    );

    const reset = await screen.findByRole('button', { name: '向きを戻す' });
    await waitFor(() => expect(reset).toBeEnabled());
    expect(screen.getByRole('img', { name: 'マグカップの 3D 表示' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.click(reset);
    expect(loaded.resetView).toHaveBeenCalled();

    unmount();
    expect(loaded.dispose).toHaveBeenCalled();
  });
});
