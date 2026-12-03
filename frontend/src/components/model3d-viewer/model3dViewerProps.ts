// 3D 表示の部品の props と文言（Model3dViewer と、React.lazy で読み込む Model3dViewerCanvas で共通）

export type Model3dViewerProps = {
  /** GLB のアドレス */
  glbUrl: string;
  /** 3D 表示の読み上げ名（「マグカップの 3D 表示」） */
  label: string;
};

/** 3D 表示を出せない（WebGL を使えない・GLB を読めない・部品を読み込めない）ときの文言 */
export const VIEWER_FAILED_MESSAGE = '3D 表示を読み込めませんでした';
