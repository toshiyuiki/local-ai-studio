import { Group } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountModel3dScene } from '../../../src/components/model3d-viewer/model3dScene';

// three.js の WebGLRenderer・GLTFLoader・OrbitControls を差し替えて（jsdom には WebGL がない）、
// 作ったものの後片付けと、作れないときの失敗だけを確かめる（描画は手動の動作確認で確かめる）

const renderer = vi.hoisted(() => ({
  instances: [] as { dispose: () => void; forceContextLoss: () => void; domElement: Element }[],
  fail: false,
}));

vi.mock('three', async (importOriginal) => {
  const original = await importOriginal<typeof import('three')>();
  class FakeWebGLRenderer {
    domElement = document.createElement('canvas');
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    constructor() {
      if (renderer.fail) throw new Error('Error creating WebGL context.');
      renderer.instances.push(this);
    }
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render() {}
  }
  return { ...original, WebGLRenderer: FakeWebGLRenderer };
});

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    loadAsync = vi.fn().mockResolvedValue({ scene: new Group() });
  },
}));

vi.mock('three/addons/controls/OrbitControls.js', async () => {
  const { Vector3 } = await import('three');
  return {
    OrbitControls: class {
      target = new Vector3();
      update() {}
      saveState() {}
      reset() {}
      dispose = vi.fn();
      addEventListener() {}
      removeEventListener() {}
    },
  };
});

describe('mountModel3dScene', () => {
  beforeEach(() => {
    renderer.instances = [];
    renderer.fail = false;
  });

  it('GLB を読み込めたら ready が解決する。捨てると WebGL の接続も手放し、canvas を外す', async () => {
    const container = document.createElement('div');
    const scene = mountModel3dScene(container, '/api/projects/1/model3d-items/12/glb');

    await expect(scene.ready).resolves.toBeUndefined();
    const [instance] = renderer.instances;
    expect(container.contains(instance.domElement)).toBe(true);

    scene.dispose();

    expect(instance.dispose).toHaveBeenCalled();
    expect(instance.forceContextLoss).toHaveBeenCalled();
    expect(container.contains(instance.domElement)).toBe(false);
  });

  it('WebGL を使えないときは ready が失敗する（捨てても例外にならない）', async () => {
    renderer.fail = true;
    const scene = mountModel3dScene(document.createElement('div'), '/glb');

    await expect(scene.ready).rejects.toThrow('Error creating WebGL context.');
    expect(() => scene.dispose()).not.toThrow();
  });
});
