import { useState } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { usePeriodFilter } from '../../components/filters/usePeriodFilter';
import { toLoadErrorMessage as toAdminLoadErrorMessage } from '../../services/admin/errorMessages';
import {
  toOptionalId,
  toProjectFilterOptions,
  toUserFilterOptions,
} from '../../services/admin/filterOptions';
import { fetchAdminProjects } from '../../services/admin/projectsApi';
import { adminQueryKeys } from '../../services/admin/queryKeys';
import { fetchUsers } from '../../services/admin/usersApi';
import { toLoadErrorMessage as toUserLoadErrorMessage } from '../../services/errors/loadErrors';
import { usageQueryKeys } from '../../services/usage/queryKeys';
import type { UsageReport } from '../../services/usage/types';
import {
  fetchAdminUsage,
  fetchMyUsage,
  type AdminUsageFilters,
} from '../../services/usage/usageApi';
import {
  TOKEN_COUNT_NOTE,
  toUsageTable,
  USAGE_EMPTY_MESSAGE,
  USAGE_PERIOD_KINDS,
} from './usageModel';
import type { UsageStatus, UsageViewProps } from './UsageView';

/** 画面の種類（admin：管理者の画面 /admin/usage、account：自分の画面 /account/usage） */
export type UsageScope = 'admin' | 'account';

/** 画面の種類ごとの見出し */
const TITLES: Record<UsageScope, string> = {
  admin: '利用状況',
  account: '自分の利用状況',
};

/** エラーの文言に使う名前 */
const LOAD_TARGET = '利用状況';

/**
 * 画面の種類ごとの、読み込みのエラーの文言の作り方。
 * 管理者の画面は管理画面の文言（403 は「この操作をする権限がありません」）、
 * 自分の画面は利用者の画面の文言（自分の画面の API は 403 を返さないため、ほかの文言は同じ）
 */
const TO_LOAD_ERROR_MESSAGE: Record<UsageScope, (error: unknown, target: string) => string> = {
  admin: toAdminLoadErrorMessage,
  account: toUserLoadErrorMessage,
};

// 利用状況の Presenter（15_screen_usage_audit.md の「2.」）。管理者の画面と自分の画面で共通に使う。
// 管理者の画面かどうかで、絞り込み・ユーザーの列を出すかと、呼ぶ API を変える。
// 管理者かどうかは土台（AdminLayout）で表示のために確かめるだけで、API の権限はサーバーが確かめる
export function useUsagePresenter(scope: UsageScope): { viewProps: UsageViewProps } {
  const isAdmin = scope === 'admin';
  const toLoadErrorMessage = TO_LOAD_ERROR_MESSAGE[scope];
  const period = usePeriodFilter(USAGE_PERIOD_KINDS, 'thisMonth');
  const [projectId, setProjectId] = useState('');
  const [userId, setUserId] = useState('');

  // 絞り込みの選択肢（管理者の画面だけ。アーカイブしたプロジェクト・無効なユーザーも含む）。
  // 読み込めないときは「すべて」だけを出す（利用状況の表示は止めない。操作ログの画面と同じ）
  const projectsQuery = useQuery({
    queryKey: adminQueryKeys.projects,
    queryFn: fetchAdminProjects,
    enabled: isAdmin,
  });
  const usersQuery = useQuery({
    queryKey: adminQueryKeys.users,
    queryFn: fetchUsers,
    enabled: isAdmin,
  });

  // 利用状況の期間には「すべて」がないため、正しい期間なら range は必ずある
  const range = period.result.ok ? period.result.range : null;
  const selectedProjectId = toOptionalId(projectId);
  const selectedUserId = toOptionalId(userId);
  const adminFilters: AdminUsageFilters | null = range && {
    ...range,
    ...(selectedProjectId !== undefined && { projectId: selectedProjectId }),
    ...(selectedUserId !== undefined && { userId: selectedUserId }),
  };

  // 自動で取り直しはしない（ウィンドウに戻ったときの取り直しは、既定の設定で止めている）。
  // 期間の入力にエラーがあるときは送らない（skipToken）
  let queryFn: (() => Promise<UsageReport>) | typeof skipToken = skipToken;
  if (isAdmin && adminFilters) queryFn = () => fetchAdminUsage(adminFilters);
  if (!isAdmin && range) queryFn = () => fetchMyUsage(range);
  const query = useQuery({
    queryKey: isAdmin ? usageQueryKeys.admin(adminFilters) : usageQueryKeys.mine(range),
    queryFn,
  });

  let status: UsageStatus | null = null;
  if (!query.data) {
    // 失敗したあとの取り直し（「再読み込み」）の間も、読み込み中と表示する
    if (query.isError && !query.isFetching) {
      status = { kind: 'error', message: toLoadErrorMessage(query.error, LOAD_TARGET) };
    } else {
      status = { kind: 'loading' };
    }
  }
  const table = query.data ? toUsageTable(query.data) : { rows: [], total: null };

  return {
    viewProps: {
      title: TITLES[scope],
      period: period.filter,
      filters: isAdmin
        ? {
            project: {
              value: projectId,
              options: toProjectFilterOptions(projectsQuery.data),
              onChange: setProjectId,
            },
            user: {
              value: userId,
              options: toUserFilterOptions(usersQuery.data),
              onChange: setUserId,
            },
          }
        : null,
      showUserColumn: isAdmin,
      note: TOKEN_COUNT_NOTE,
      showResults: range !== null,
      status,
      errorMessage:
        query.data && query.isError && !query.isFetching
          ? toLoadErrorMessage(query.error, LOAD_TARGET)
          : null,
      rows: table.rows,
      total: table.total,
      emptyMessage: USAGE_EMPTY_MESSAGE,
      reloading: query.isFetching,
      onReload: () => void query.refetch(),
    },
  };
}
