import type {
  AdminProject,
  AdminProjectUpdateRequest,
  ProjectFeatures,
  ProjectFeaturesUpdate,
} from '../../../services/admin/types';
import { FEATURES } from '../../../services/projects/features';
import type { FeatureCheckbox } from './FeatureCheckboxesView';

// プロジェクトの追加・詳細の画面で使う Model（入力と、変えた項目の取り出し）

/** 基本の情報の入力 */
export type ProjectDraft = {
  name: string;
  description: string;
  features: ProjectFeatures;
};

/** すべての機能が無効（追加のダイアログの既定） */
export const NO_FEATURES: ProjectFeatures = {
  chat: false,
  image: false,
  rag: false,
  image_search: false,
  model3d: false,
  sound: false,
  voice: false,
};

/** 機能のチェックボックスの表示を作る */
export function toFeatureCheckboxes(features: ProjectFeatures): FeatureCheckbox[] {
  return FEATURES.map((feature) => ({
    key: feature.key,
    label: feature.label,
    checked: features[feature.key],
  }));
}

/** サーバーの値から、入力の初期値を作る */
export function toProjectDraft(project: AdminProject): ProjectDraft {
  return {
    name: project.name,
    description: project.description,
    features: { ...project.features },
  };
}

/** 変えた項目だけを、PATCH で送る形にする。機能も、変えた機能だけを送る（変えた項目がなければ空） */
export function changedProjectFields(
  project: AdminProject,
  draft: ProjectDraft,
): AdminProjectUpdateRequest {
  const body: AdminProjectUpdateRequest = {};
  if (draft.name !== project.name) body.name = draft.name;
  if (draft.description !== project.description) body.description = draft.description;
  const features: ProjectFeaturesUpdate = {};
  for (const feature of FEATURES) {
    if (draft.features[feature.key] !== project.features[feature.key]) {
      features[feature.key] = draft.features[feature.key];
    }
  }
  if (Object.keys(features).length > 0) body.features = features;
  return body;
}

/** アーカイブする確認の文言 */
export const ARCHIVE_CONFIRM_MESSAGE =
  'メンバーはこのプロジェクトを使えなくなります。データは残り、解除すれば元に戻ります';

/** メンバーから外す確認の文言 */
export function removeMemberConfirmMessage(displayName: string): string {
  return `${displayName}さんをメンバーから外します。チャット履歴などのデータは残ります`;
}
