import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { usePeriodFilter } from '../../../components/filters/usePeriodFilter';
import {
  AUDIT_ACTION_CATEGORIES,
  AUDIT_LOG_PERIOD_KINDS,
  auditActionLabel,
  auditTargetLabel,
  auditUserLabel,
  formatAuditDetail,
} from '../../../services/admin/auditLogFormat';
import {
  AUDIT_LOG_PAGE_SIZE,
  fetchAuditLogs,
  type AuditLogFilters,
} from '../../../services/admin/auditLogsApi';
import { toLoadErrorMessage } from '../../../services/admin/errorMessages';
import {
  toOptionalId,
  toProjectFilterOptions,
  toUserFilterOptions,
} from '../../../services/admin/filterOptions';
import { fetchAdminProjects } from '../../../services/admin/projectsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { fetchUsers } from '../../../services/admin/usersApi';
import { formatDateTimeWithSeconds } from '../../../services/text/dateTime';
import type { AuditLogListStatus, AuditLogListViewProps } from './AuditLogListView';

/** エラーの文言に使う名前 */
const LOAD_TARGET = '操作ログ';

// 操作ログの Presenter（15_screen_usage_audit.md の「3.」）。
// 管理者かどうかは土台（AdminLayout）で表示のために確かめるだけで、API の権限はサーバーが確かめる
export function useAuditLogListPresenter(): { viewProps: AuditLogListViewProps } {
  const period = usePeriodFilter(AUDIT_LOG_PERIOD_KINDS, 'all');
  const [userId, setUserId] = useState('');
  const [actionCategory, setActionCategory] = useState('');
  const [projectId, setProjectId] = useState('');

  // 絞り込みの選択肢（無効なユーザー・アーカイブしたプロジェクトも含む）。
  // 読み込めないときは「すべて」だけを出す（操作ログの表示は止めない）
  const usersQuery = useQuery({ queryKey: adminQueryKeys.users, queryFn: fetchUsers });
  const projectsQuery = useQuery({
    queryKey: adminQueryKeys.projects,
    queryFn: fetchAdminProjects,
  });

  const selectedUserId = toOptionalId(userId);
  const selectedProjectId = toOptionalId(projectId);
  const filters: AuditLogFilters = {
    ...(period.result.ok && period.result.range ? period.result.range : {}),
    ...(selectedUserId !== undefined && { userId: selectedUserId }),
    ...(actionCategory !== '' && { action: actionCategory }),
    ...(selectedProjectId !== undefined && { projectId: selectedProjectId }),
  };

  // 絞り込みごとに別のキーにし、絞り込みを変えたら最初から読み込み直す。
  // 自動で取り直しはしない（ウィンドウに戻ったときの取り直しは、既定の設定で止めている）
  const query = useInfiniteQuery({
    queryKey: adminQueryKeys.auditLogs(filters),
    queryFn: ({ pageParam }) => fetchAuditLogs(filters, pageParam),
    initialPageParam: undefined as number | undefined,
    // 返った行が 100 行のときだけ、次の行があるとみなす（24_api_usage_audit.md の「3.」）
    getNextPageParam: (lastPage) =>
      lastPage.length === AUDIT_LOG_PAGE_SIZE ? lastPage[lastPage.length - 1].id : undefined,
    // 期間の入力にエラーがあるときは送らない
    enabled: period.result.ok,
    // 見ていない絞り込みの行は残さない（前の絞り込みに戻したときも、最初の 100 行から読み込み直す）
    gcTime: 0,
  });

  const logs = query.data?.pages.flat() ?? [];
  let status: AuditLogListStatus | null = null;
  if (!query.data) {
    // 失敗したあとの取り直し（「再読み込み」）の間も、読み込み中と表示する
    if (query.isError && !query.isFetching) {
      status = { kind: 'error', message: toLoadErrorMessage(query.error, LOAD_TARGET) };
    } else {
      status = { kind: 'loading' };
    }
  }

  return {
    viewProps: {
      period: period.filter,
      user: {
        value: userId,
        options: toUserFilterOptions(usersQuery.data),
        onChange: setUserId,
      },
      actionCategory: {
        value: actionCategory,
        options: AUDIT_ACTION_CATEGORIES,
        onChange: setActionCategory,
      },
      project: {
        value: projectId,
        options: toProjectFilterOptions(projectsQuery.data),
        onChange: setProjectId,
      },
      showResults: period.result.ok,
      status,
      rows: logs.map((log) => ({
        id: log.id,
        createdAt: formatDateTimeWithSeconds(log.created_at),
        user: auditUserLabel(log),
        action: auditActionLabel(log.action),
        project: log.project_name ?? '',
        target: auditTargetLabel(log),
        detail: formatAuditDetail(log.detail),
      })),
      errorMessage:
        query.data && query.isError && !query.isFetching
          ? toLoadErrorMessage(query.error, LOAD_TARGET)
          : null,
      canLoadMore: query.hasNextPage,
      loadingMore: query.isFetchingNextPage,
      onLoadMore: () => void query.fetchNextPage(),
      reloading: query.isFetching && !query.isFetchingNextPage,
      onReload: () => void query.refetch(),
    },
  };
}
