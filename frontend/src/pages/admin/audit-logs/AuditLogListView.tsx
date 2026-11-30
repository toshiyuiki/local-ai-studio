import FilterSelectView, { type SelectFilter } from '../../../components/filters/FilterSelectView';
import PeriodFilterView, { type PeriodFilter } from '../../../components/filters/PeriodFilterView';
import Button from '../../../components/ui/Button';
import LoadingText from '../../../components/ui/LoadingText';
import Message from '../../../components/ui/Message';
import Table, { type TableColumn } from '../../../components/ui/Table';

/** 操作ログの表の行（表示する文字列） */
export type AuditLogRow = {
  id: number;
  /** 「2026-11-21 10:00:05」の形 */
  createdAt: string;
  /** 「表示名（ログイン ID）」。ユーザーがいないときはログイン ID だけ */
  user: string;
  /** 操作の日本語 */
  action: string;
  /** プロジェクトの名前（ないときは空） */
  project: string;
  /** 「会話 #12」の形（ないときは空） */
  target: string;
  /** detail の「項目: 値」（空のときは空） */
  detail: string;
};

/** 表の上の表示（取得中・取得のエラー。表を出すときは null） */
export type AuditLogListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type AuditLogListViewProps = {
  period: PeriodFilter;
  user: SelectFilter;
  actionCategory: SelectFilter;
  project: SelectFilter;
  /**
   * 表を出すか（期間の入力にエラーがあるときは、読み込まずに表も出さない）。
   * false のときは、status・行・ボタンを出さない
   */
  showResults: boolean;
  /** 最初の読み込みの状態（読み込めたときは null） */
  status: AuditLogListStatus | null;
  rows: readonly AuditLogRow[];
  /** 読み込めた行があるときの、再読み込み・「さらに読み込む」のエラー */
  errorMessage: string | null;
  /** 「さらに読み込む」を出すか（返った行が 100 行のときだけ） */
  canLoadMore: boolean;
  /** 「さらに読み込む」の読み込み中 */
  loadingMore: boolean;
  onLoadMore: () => void;
  /** 再読み込みの読み込み中 */
  reloading: boolean;
  onReload: () => void;
};

const COLUMNS: readonly TableColumn<AuditLogRow>[] = [
  { key: 'createdAt', header: '日時', render: (row) => row.createdAt },
  { key: 'user', header: 'ユーザー', render: (row) => row.user },
  { key: 'action', header: '操作', render: (row) => row.action },
  { key: 'project', header: 'プロジェクト', render: (row) => row.project },
  { key: 'target', header: '対象', render: (row) => row.target },
  { key: 'detail', header: '内容', render: (row) => row.detail },
];

// 操作ログの表示（/admin/audit-logs。15_screen_usage_audit.md の「3.」）
export default function AuditLogListView(props: AuditLogListViewProps) {
  return (
    <section>
      <h1>操作ログ</h1>
      <div className="filter-bar" role="group" aria-label="絞り込み">
        <PeriodFilterView period={props.period} />
        <FilterSelectView label="ユーザー" filter={props.user} />
        <FilterSelectView label="操作の種類" filter={props.actionCategory} />
        <FilterSelectView label="プロジェクト" filter={props.project} />
      </div>
      {props.showResults && (
        <>
          <div className="page-actions">
            <Button onClick={props.onReload} disabled={props.reloading} icon="refresh">
              再読み込み
            </Button>
          </div>
          {props.status?.kind === 'loading' && <LoadingText />}
          {props.status?.kind === 'error' && <Message kind="error">{props.status.message}</Message>}
          {props.status === null && (
            <>
              {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
              <Table
                label="操作ログの一覧"
                columns={COLUMNS}
                rows={props.rows}
                rowKey={(row) => row.id}
                emptyMessage="操作ログはありません"
              />
              {props.canLoadMore && (
                <div className="load-more">
                  {/* 再読み込みの間に読み足すと、再読み込みが取り消されるため押せなくする */}
                  <Button
                    onClick={props.onLoadMore}
                    disabled={props.loadingMore || props.reloading}
                  >
                    さらに読み込む
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
