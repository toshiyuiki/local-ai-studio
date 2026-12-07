import type { FeatureKey, ProjectFeatures } from './types';

// AI 機能の並び・名前・画面のアドレス（11_screen_user_project.md の「1.」「2.」）

/** 機能の情報 */
export type FeatureInfo = {
  key: FeatureKey;
  /** 画面のアドレスの最後の部分（/projects/1/chat の chat） */
  path: string;
  /** 画面に表示する名前 */
  label: string;
};

/** 無効な機能の画面を開いたときの文言（機能の画面とチャットの画面で使う） */
export const FEATURE_DISABLED_MESSAGE = 'この機能はこのプロジェクトでは使えません';

/** 機能の一覧（この順に、左のメニューに並べ、最初の機能を決める） */
export const FEATURES: readonly FeatureInfo[] = [
  { key: 'chat', path: 'chat', label: 'チャット' },
  { key: 'image', path: 'images', label: '画像生成' },
  { key: 'rag', path: 'rag', label: 'RAG' },
  { key: 'image_search', path: 'image-search', label: '画像検索' },
  // フェーズ9（18_screen_model3d.md の「2.」）
  { key: 'model3d', path: 'model3d', label: '3D モデル' },
  // フェーズ10（19_screen_sound.md の「2.」）
  { key: 'sound', path: 'sound', label: '効果音' },
  // フェーズ11（1A_screen_voice.md の「2.」）
  { key: 'voice', path: 'voice', label: 'ボイス' },
];

/** 機能の情報を返す */
export function featureInfo(key: FeatureKey): FeatureInfo {
  const info = FEATURES.find((feature) => feature.key === key);
  if (!info) throw new Error(`不明な機能です：${key}`);
  return info;
}

/** 画面のアドレスの部分（chat・images・rag・image-search・model3d・sound・voice）から機能を返す。機能の画面でなければ null */
export function featureFromPath(path: string | undefined): FeatureKey | null {
  return FEATURES.find((feature) => feature.path === path)?.key ?? null;
}

/** 有効な機能だけを、並びの順に返す */
export function enabledFeatures(features: ProjectFeatures): FeatureInfo[] {
  return FEATURES.filter((feature) => features[feature.key]);
}

/** 有効な機能のうち最初のもの。1つもなければ null */
export function firstEnabledFeature(features: ProjectFeatures): FeatureInfo | null {
  return enabledFeatures(features)[0] ?? null;
}

/** プロジェクトの画面のアドレス（機能を指定しなければ /projects/{id}） */
export function projectPath(projectId: number, feature?: FeatureKey): string {
  const base = `/projects/${projectId}`;
  return feature ? `${base}/${featureInfo(feature).path}` : base;
}

/** 有効な機能の名前を「チャット・画像生成」のように並べる。なければ「なし」 */
export function featureLabels(features: ProjectFeatures): string {
  const labels = enabledFeatures(features).map((feature) => feature.label);
  return labels.length > 0 ? labels.join('・') : 'なし';
}

/**
 * 画像ライブラリの画面のアドレスの最後の部分（/projects/1/image-libraries の image-libraries）。
 * 画像ライブラリは機能ではないので FEATURES には入れない（17_screen_layout.md の「3.」）
 */
export const IMAGE_LIBRARIES_PATH = 'image-libraries';

/** 画像ライブラリの画面の名前（左のメニューの項目と、画面の見出し） */
export const IMAGE_LIBRARIES_LABEL = '画像ライブラリ';

/** 画像ライブラリの画面を出せるか（画像検索が有効なプロジェクトだけ） */
export function hasImageLibraries(features: ProjectFeatures): boolean {
  return features.image_search;
}

/** プロジェクトの画像ライブラリの画面のアドレス（/projects/{id}/image-libraries） */
export function imageLibrariesPath(projectId: number): string {
  return `${projectPath(projectId)}/${IMAGE_LIBRARIES_PATH}`;
}

/**
 * プロジェクトを切り替えたときに移る先（11_screen_user_project.md の「2.」、17_screen_layout.md の「3.」）。
 * `currentPath` は今の画面のアドレスの /projects/{id}/ のあとの最初の部分（chat・images・image-libraries など。プロジェクトの画面でなければ undefined）。
 * 同じ機能（または画像ライブラリ）の画面へ移り、移った先で使えなければ /projects/{id}（最初の機能へ移す）
 */
export function projectSwitchPath(
  projectId: number,
  features: ProjectFeatures,
  currentPath: string | undefined,
): string {
  if (currentPath === IMAGE_LIBRARIES_PATH) {
    return hasImageLibraries(features) ? imageLibrariesPath(projectId) : projectPath(projectId);
  }
  const feature = featureFromPath(currentPath);
  return feature && features[feature] ? projectPath(projectId, feature) : projectPath(projectId);
}
