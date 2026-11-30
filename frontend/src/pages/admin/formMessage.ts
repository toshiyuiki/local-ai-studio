import { toMutationErrorMessage } from '../../services/admin/errorMessages';

// 管理画面で共通に使う Model（フォームの上に出すメッセージ）

/** フォームの上に出すメッセージ（成功・失敗） */
export type FormMessage = { kind: 'success' | 'error'; text: string };

/** 成功のメッセージ */
export function successMessage(text: string): FormMessage {
  return { kind: 'success', text };
}

/** 失敗のメッセージ */
export function errorMessage(text: string): FormMessage {
  return { kind: 'error', text };
}

/**
 * アーカイブ・アーカイブの解除に成功したときのメッセージ（プロジェクト・ナレッジ・画像ライブラリの詳細で共通）
 * @param archived 変えたあとにアーカイブ済みか
 */
export function archiveSuccessMessage(archived: boolean): FormMessage {
  return successMessage(archived ? 'アーカイブしました' : 'アーカイブを解除しました');
}

/**
 * アーカイブ・アーカイブの解除に失敗したときのメッセージ（プロジェクト・ナレッジ・画像ライブラリの詳細で共通）
 * @param archived アーカイブしようとしたか（false は解除）
 */
export function archiveErrorMessage(error: unknown, archived: boolean): FormMessage {
  return errorMessage(toMutationErrorMessage(error, archived ? 'アーカイブ' : 'アーカイブを解除'));
}
