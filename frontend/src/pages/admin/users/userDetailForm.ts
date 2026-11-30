import type {
  AdminUserDetail,
  AdminUserUpdateRequest,
  UserRole,
} from '../../../services/admin/types';

// ユーザーの詳細の画面だけで使う Model（基本の情報の入力と、変えた項目の取り出し）

/** 基本の情報の入力 */
export type UserBasicDraft = {
  displayName: string;
  role: UserRole;
  isActive: boolean;
};

/** サーバーの値から、入力の初期値を作る */
export function toUserBasicDraft(user: AdminUserDetail): UserBasicDraft {
  return { displayName: user.display_name, role: user.role, isActive: user.is_active };
}

/** 変えた項目だけを、PATCH で送る形にする（変えた項目がなければ空のオブジェクト） */
export function changedUserFields(
  user: AdminUserDetail,
  draft: UserBasicDraft,
): AdminUserUpdateRequest {
  const body: AdminUserUpdateRequest = {};
  if (draft.displayName !== user.display_name) body.display_name = draft.displayName;
  if (draft.role !== user.role) body.role = draft.role;
  if (draft.isActive !== user.is_active) body.is_active = draft.isActive;
  return body;
}

/** 無効にする確認の文言 */
export function deactivateConfirmMessage(displayName: string): string {
  return `${displayName}さんを無効にします。ログイン中であればすぐにログアウトされます`;
}

/** パスワードを再設定する確認の文言 */
export function passwordResetConfirmMessage(displayName: string): string {
  return `${displayName}さんのパスワードを再設定します。ログイン中であればすぐにログアウトされます`;
}
