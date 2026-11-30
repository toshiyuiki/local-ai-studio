import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import Message from '../../../components/ui/Message';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行 */
export type UserListRow = {
  id: number;
  loginId: string;
  displayName: string;
  /** 「管理者」「一般」 */
  role: string;
  /** 「有効」「無効」 */
  status: string;
  /** 「2026-11-13 10:00」の形 */
  createdAt: string;
  /** 詳細の画面のパス */
  detailPath: string;
};

export type UserListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly UserListRow[];
  /** 成功のメッセージ（「ユーザーを追加しました」など。なければ null） */
  message: string | null;
  onReload: () => void;
  onAdd: () => void;
};

const COLUMNS: readonly TableColumn<UserListRow>[] = [
  {
    key: 'loginId',
    header: 'ログイン ID',
    render: (row) => <Link to={row.detailPath}>{row.loginId}</Link>,
  },
  { key: 'displayName', header: '表示名', render: (row) => row.displayName },
  { key: 'role', header: 'ロール', render: (row) => row.role },
  { key: 'status', header: '状態', render: (row) => row.status },
  { key: 'createdAt', header: '作成日時', render: (row) => row.createdAt },
];

// ユーザーの一覧の表示（/admin/users）
export default function UserListView(props: UserListViewProps) {
  return (
    <section>
      <h1>ユーザー</h1>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} icon="add">
          ユーザーを追加
        </Button>
      </div>
      {props.message && <Message kind="success">{props.message}</Message>}
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="ユーザーの一覧"
          columns={COLUMNS}
          rows={props.rows}
          rowKey={(row) => row.id}
          emptyMessage="ユーザーがいません"
        />
      )}
    </section>
  );
}
