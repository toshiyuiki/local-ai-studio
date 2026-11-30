import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import CheckboxField from '../../../components/ui/CheckboxField';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行 */
export type ImageLibraryListRow = {
  id: number;
  name: string;
  imageCount: number;
  projectCount: number;
  /** 「利用中」「アーカイブ済み」 */
  status: string;
  /** 「2026-11-13 10:00」の形 */
  createdAt: string;
  /** 詳細の画面のパス */
  detailPath: string;
};

export type ImageLibraryListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly ImageLibraryListRow[];
  /** アーカイブ済みも表示するか */
  includeArchived: boolean;
  onIncludeArchivedChange: (value: boolean) => void;
  onReload: () => void;
  onAdd: () => void;
};

const COLUMNS: readonly TableColumn<ImageLibraryListRow>[] = [
  { key: 'name', header: '名称', render: (row) => <Link to={row.detailPath}>{row.name}</Link> },
  { key: 'imageCount', header: '画像数', render: (row) => row.imageCount },
  { key: 'projectCount', header: '割り当てたプロジェクト数', render: (row) => row.projectCount },
  { key: 'status', header: '状態', render: (row) => row.status },
  { key: 'createdAt', header: '作成日時', render: (row) => row.createdAt },
];

// 画像ライブラリの一覧の表示（/admin/image-libraries）
export default function ImageLibraryListView(props: ImageLibraryListViewProps) {
  return (
    <section>
      <h1>画像ライブラリ</h1>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} icon="add">
          画像ライブラリを追加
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
          label="画像ライブラリの一覧"
          columns={COLUMNS}
          rows={props.rows}
          rowKey={(row) => row.id}
          emptyMessage="画像ライブラリがありません"
        />
      )}
    </section>
  );
}
