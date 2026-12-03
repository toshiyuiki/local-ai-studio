import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// 3D 表示の three.js の部分（18_screen_model3d.md の「3.」の「3D 表示」）。
// React に依存しない。この部品のフォルダの Model3dViewerCanvas だけが使い、React.lazy で画面を開いたときだけ読み込む

/** 3D 表示の操作 */
export type Model3dScene = {
  /** GLB を読み込んで最初の表示ができたら解決する。WebGL を使えない・GLB を読めないときは失敗する */
  ready: Promise<void>;
  /** 最初の向き（形の全体が入る斜めの向き）に戻す */
  resetView: () => void;
  /** 描画を止め、作ったものを捨てる（画面から外すとき） */
  dispose: () => void;
};

/** 最初に見る向き（右・上・手前から見下ろす斜めの向き。glTF は y が上） */
const VIEW_DIRECTION = new Vector3(1, 0.8, 1.2).normalize();

/** 形の全体が入るように、カメラの位置と回す中心を決める */
function fitCamera(camera: PerspectiveCamera, controls: OrbitControls, model: Object3D) {
  const box = new Box3().setFromObject(model);
  const center = box.getCenter(new Vector3());
  // 外接球の半径（大きさがない形でも割り算が壊れないよう、下限を付ける）
  const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1e-4);
  const distance = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.1;
  camera.position.copy(center).addScaledVector(VIEW_DIRECTION, distance);
  camera.near = distance / 100;
  camera.far = distance * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  // 「向きを戻す」で戻る向きとして覚える
  controls.saveState();
}

/** 読み込んだ形の形状・材質・テクスチャを捨てる */
function disposeObject(object: Object3D) {
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    child.geometry.dispose();
    const materials: Material[] = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && 'isTexture' in value) {
          (value as { dispose: () => void }).dispose();
        }
      }
      material.dispose();
    }
  });
}

/**
 * container の中に 3D 表示を作り、glbUrl の GLB を読み込む。
 * マウス（タッチ）で回す・ずらす・寄せることができる。背景は透明にし、container の背景（画面のテーマの色）を見せる。
 * 例外は投げず、失敗は ready の失敗で知らせる
 */
export function mountModel3dScene(container: HTMLElement, glbUrl: string): Model3dScene {
  let disposed = false;
  let cleanup: () => void = () => {};
  let resetView: () => void = () => {};

  const ready = (async () => {
    // WebGL を使えない環境では、ここで例外になる
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.className = 'model3d-viewer__canvas';
    container.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(40, 1, 0.01, 100);
    // 光はカメラに付ける（どの向きから見ても、見ている面が明るくなるように）
    scene.add(new HemisphereLight(0xffffff, 0x666666, 1.6));
    const light = new DirectionalLight(0xffffff, 1.8);
    light.position.set(1, 1, 2);
    camera.add(light);
    scene.add(camera);

    const controls = new OrbitControls(camera, renderer.domElement);
    const render = () => renderer.render(scene, camera);
    // 動かしたときだけ描く（ずっと描き続けない）
    controls.addEventListener('change', render);

    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(container);

    let model: Object3D | null = null;
    cleanup = () => {
      observer?.disconnect();
      controls.removeEventListener('change', render);
      controls.dispose();
      if (model) disposeObject(model);
      renderer.dispose();
      // WebGL の接続を手放す（カードで次々に開くと、ブラウザの接続の上限を超えるため）
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    if (disposed) {
      cleanup();
      return;
    }

    const gltf = await new GLTFLoader().loadAsync(glbUrl);
    model = gltf.scene;
    if (disposed) {
      disposeObject(model);
      return;
    }
    scene.add(model);
    resize();
    fitCamera(camera, controls, model);
    render();
    resetView = () => {
      controls.reset();
      render();
    };
  })();

  return {
    ready,
    resetView: () => resetView(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cleanup();
    },
  };
}
