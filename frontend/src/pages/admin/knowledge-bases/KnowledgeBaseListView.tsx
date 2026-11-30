import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import CheckboxField from '../../../components/ui/CheckboxField';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行 */
export type KnowledgeBaseListRow = {
  id: number;
  name: string;
  documentCount: number;
  projectCount: number;
  /** 「利用中」「アーカイブ済み」 */
  status: string;
  /** 「2026-11-13 10:00」の形 */
  createdAt: string;
  /** 詳細の画面のパス */
  detailPath: string;
};

export type KnowledgeBaseListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly KnowledgeBaseListRow[];
  /** アーカイブ済みも表示するか */
  includeArchived: boolean;
  onIncludeArchivedChange: (value: boolean) => void;
  onReload: () => void;
  onAdd: () => void;
};

const COLUMNS: readonly TableColumn<KnowledgeBaseListRow>[] = [
  { key: 'name', header: '名称', render: (row) => <Link to={row.detailPath}>{row.name}</Link> },
  { key: 'documentCount', header: '文書数', render: (row) => row.documentCount },
  { key: 'projectCount', header: '割り当てたプロジェクト数', render: (row) => row.projectCount },
  { key: 'status', header: '状態', render: (row) => row.status },
  { key: 'createdAt', header: '作成日時', render: (row) => row.createdAt },
];

// ナレッジの一覧の表示（/admin/knowledge-bases）
export default function KnowledgeBaseListView(props: KnowledgeBaseListViewProps) {
  return (
    <section>
      <h1>ナレッジ</h1>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} icon="add">
          ナレッジを追加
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
          label="ナレッジの一覧"
          columns={COLUMNS}
          rows={props.rows}
          rowKey={(row) => row.id}
          emptyMessage="ナレッジがありません"
        />
      )}
    </section>
  );
}
