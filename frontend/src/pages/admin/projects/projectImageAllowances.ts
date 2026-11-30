// プロジェクトの詳細の「利用できる画像生成モデル」「利用できる LoRA」の区画で使う Model
// （14_screen_image.md の「2.」）。2つの区画は作りが同じため、kind で切り替える

/** どちらの区画か（画像生成モデルか LoRA か） */
export type ImageAllowanceKind = 'imageModels' | 'loras';

/** 区画の文言 */
export type ImageAllowanceTexts = {
  /** 見出し */
  heading: string;
  /** 見出しの要素の id */
  headingId: string;
  /** チェックボックスの並びの見出し */
  legend: string;
  /** 並べるものがないときの文言 */
  emptyMessage: string;
  /** 画像生成が無効なプロジェクトで出す注意 */
  imageDisabledNotice: string;
  /** 読み込めなかったときの文言に使う名前 */
  loadTarget: string;
  /** チェックボックスの name の前につける文字列 */
  checkboxNamePrefix: string;
};

export const IMAGE_ALLOWANCE_TEXTS: Record<ImageAllowanceKind, ImageAllowanceTexts> = {
  imageModels: {
    heading: '利用できる画像生成モデル',
    headingId: 'project-image-models-heading',
    legend: '許可する画像生成モデル',
    emptyMessage: '画像生成モデルがありません',
    imageDisabledNotice: '画像生成が無効のため、メンバーはこの画像生成モデルを使えません',
    loadTarget: '利用できる画像生成モデル',
    checkboxNamePrefix: 'image_model_',
  },
  loras: {
    heading: '利用できる LoRA',
    headingId: 'project-loras-heading',
    legend: '許可する LoRA',
    emptyMessage: 'LoRA がありません',
    imageDisabledNotice: '画像生成が無効のため、メンバーはこの LoRA を使えません',
    loadTarget: '利用できる LoRA',
    checkboxNamePrefix: 'lora_',
  },
};

/** ComfyUI の一覧を取得できないときの注意 */
export const COMFYUI_UNAVAILABLE_NOTICE = 'ComfyUI に接続できません。許可を外すことだけができます';

/** 許可しているが ComfyUI にないもののラベル */
export function missingInComfyUILabel(name: string): string {
  return `${name}（ComfyUI にありません）`;
}

/** 「利用できる画像生成モデル」「利用できる LoRA」の区画に渡す値 */
export type ProjectImageAllowanceSectionProps = {
  kind: ImageAllowanceKind;
  projectId: number;
  /** プロジェクトで画像生成が有効か（保存済みの値） */
  imageEnabled: boolean;
};
