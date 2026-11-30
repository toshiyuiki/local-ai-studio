import type { AdminProject, AdminUser } from './types';

// 絞り込みのユーザー・プロジェクトの選択欄（15_screen_usage_audit.md の「2.」「3.」）。
// 利用状況（管理者の画面）と操作ログの画面で共通に使う

/** 選択欄の選択肢 */
export type FilterOption = { value: string; label: string };

/** 「すべて」の選択肢（値は空。絞り込まない） */
export const ALL_FILTER_OPTION: FilterOption = { value: '', label: 'すべて' };

/**
 * ユーザーの選択肢（先頭に「すべて」。値はユーザーの ID、表示は「表示名（ログイン ID）」）。
 * 一覧を読めていない・読めないとき（undefined）は「すべて」だけにする
 */
export function toUserFilterOptions(users: readonly AdminUser[] | undefined): FilterOption[] {
  return [
    ALL_FILTER_OPTION,
    ...(users ?? []).map((user) => ({
      value: String(user.id),
      label: `${user.display_name}（${user.login_id}）`,
    })),
  ];
}

/**
 * プロジェクトの選択肢（先頭に「すべて」。値はプロジェクトの ID、表示は名前）。
 * 一覧を読めていない・読めないとき（undefined）は「すべて」だけにする
 */
export function toProjectFilterOptions(
  projects: readonly AdminProject[] | undefined,
): FilterOption[] {
  return [
    ALL_FILTER_OPTION,
    ...(projects ?? []).map((project) => ({ value: String(project.id), label: project.name })),
  ];
}

/** 選択欄の値（ID の文字列。「すべて」は空）を、API に送る ID にする */
export function toOptionalId(value: string): number | undefined {
  return value === '' ? undefined : Number(value);
}
