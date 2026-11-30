import FilterSelectView, { type SelectFilter } from '../../components/filters/FilterSelectView';
import PeriodFilterView, { type PeriodFilter } from '../../components/filters/PeriodFilterView';
import Button from '../../components/ui/Button';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import Table, { type TableColumn } from '../../components/ui/Table';
import type { UsageTableRow } from './usageModel';

/** 表の上の表示（取得中・取得のエラー。表を出すときは null） */
export type UsageStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type UsageViewProps = {
  /** 見出し */
  title: string;
  period: PeriodFilter;
  /** プロジェクト・ユーザーの絞り込み（管理者の画面だけ。自分の画面では null） */
  filters: { project: SelectFilter; user: SelectFilter } | null;
  /** ユーザーの列を出すか（管理者の画面だけ） */
  showUserColumn: boolean;
  /** 表の上の注記（トークン数を数え始めた日） */
  note: string;
  /**
   * 表を出すか（期間の入力にエラーがあるときは、読み込まずに表も出さない）。
   * false のときは、status・注記・表・ボタンを出さない
   */
  showResults: boolean;
  /** 読み込みの状態（読み込めたときは null） */
  status: UsageStatus | null;
  rows: readonly UsageTableRow[];
  /** 読み込めた表があるときの、再読み込みのエラー */
  errorMessage: string | null;
  /** 合計の行（行がないときは null） */
  total: UsageTableRow | null;
  /** 行がないときの文言 */
  emptyMessage: string;
  /** 再読み込みの読み込み中 */
  reloading: boolean;
  onReload: () => void;
};

const PROJECT_COLUMN: TableColumn<UsageTableRow> = {
  key: 'project',
  header: 'プロジェクト',
  render: (row) => row.project,
};
const USER_COLUMN: TableColumn<UsageTableRow> = {
  key: 'user',
  header: 'ユーザー',
  render: (row) => row.user,
};
const COUNT_COLUMNS: readonly TableColumn<UsageTableRow>[] = [
  { key: 'chat', header: 'チャット', render: (row) => row.chat },
  { key: 'rag', header: 'RAG', render: (row) => row.rag },
  { key: 'tokens', header: 'トークン', render: (row) => row.tokens },
  { key: 'images', header: '画像', render: (row) => row.images },
];
/** 管理者の画面の列（ユーザーの列あり） */
const ADMIN_COLUMNS = [PROJECT_COLUMN, USER_COLUMN, ...COUNT_COLUMNS];
/** 自分の画面の列（ユーザーの列なし） */
const ACCOUNT_COLUMNS = [PROJECT_COLUMN, ...COUNT_COLUMNS];

// 利用状況の表示（/admin/usage・/account/usage。15_screen_usage_audit.md の「2.」）
export default function UsageView(props: UsageViewProps) {
  const { filters } = props;
  return (
    <section>
      <h1>{props.title}</h1>
      <div className="filter-bar" role="group" aria-label="絞り込み">
        <PeriodFilterView period={props.period} />
        {filters && (
          <>
            <FilterSelectView label="プロジェクト" filter={filters.project} />
            <FilterSelectView label="ユーザー" filter={filters.user} />
          </>
        )}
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
              <p className="table-note">{props.note}</p>
              <Table
                label="利用状況の一覧"
                columns={props.showUserColumn ? ADMIN_COLUMNS : ACCOUNT_COLUMNS}
                rows={props.rows}
                rowKey={(row) => row.key}
                emptyMessage={props.emptyMessage}
                footer={props.total}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
