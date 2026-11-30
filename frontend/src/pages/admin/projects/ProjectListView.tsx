import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import CheckboxField from '../../../components/ui/CheckboxField';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行 */
export type ProjectListRow = {
  id: number;
  name: string;
  /** 「チャット・画像生成」「なし」 */
  features: string;
  memberCount: number;
  /** 「利用中」「アーカイブ済み」 */
  status: string;
  /** 「2026-11-13 10:00」の形 */
  createdAt: string;
  /** 詳細の画面のパス */
  detailPath: string;
};

export type ProjectListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly ProjectListRow[];
  /** アーカイブ済みも表示するか */
  includeArchived: boolean;
  onIncludeArchivedChange: (value: boolean) => void;
  onReload: () => void;
  onAdd: () => void;
};

const COLUMNS: readonly TableColumn<ProjectListRow>[] = [
  { key: 'name', header: '名称', render: (row) => <Link to={row.detailPath}>{row.name}</Link> },
  { key: 'features', header: '有効な機能', render: (row) => row.features },
  { key: 'memberCount', header: 'メンバー数', render: (row) => row.memberCount },
  { key: 'status', header: '状態', render: (row) => row.status },
  { key: 'createdAt', header: '作成日時', render: (row) => row.createdAt },
];

// プロジェクトの一覧の表示（/admin/projects）
export default function ProjectListView(props: ProjectListViewProps) {
  return (
    <section>
      <h1>プロジェクト</h1>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} icon="add">
          プロジェクトを追加
        </Button>
        <CheckboxField
          label="アーカイブ済みも表示する"
          checked={props.includeArchived}
          onChange={(e) => props.onIncludeArchivedChange(e.target.checked)}
        />
      </div>
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="プロジェクトの一覧"
          columns={COLUMNS}
          rows={props.rows}
          rowKey={(row) => row.id}
          emptyMessage="プロジェクトがありません"
        />
      )}
    </section>
  );
}
