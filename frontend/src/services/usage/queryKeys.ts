import type { PeriodRange } from '../period/period';
import type { AdminUsageFilters } from './usageApi';

// 利用量の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 絞り込みごとに別のキーにし、絞り込みを変えたら読み込み直す。
// 期間の入力にエラーがあって読み込まないときは、絞り込みを null にする
export const usageQueryKeys = {
  /** すべてのユーザー・プロジェクトの利用量（管理者。前の部分は管理画面のキーとそろえる） */
  admin: (filters: AdminUsageFilters | null) => ['admin', 'usage', filters] as const,
  /** 自分の利用量 */
  mine: (range: PeriodRange | null) => ['account', 'usage', range] as const,
};
