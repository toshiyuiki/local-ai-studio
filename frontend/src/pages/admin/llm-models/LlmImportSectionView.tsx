import type { ReactNode } from 'react';
import Button from '../../../components/ui/Button';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** ファイルの表の行 */
export type LlmImportFileRow = {
  fileName: string;
  /** 「468.6 MB」の形 */
  size: string;
  /** 「2026-12-08 10:00」の形 */
  modifiedAt: string;
};

export type LlmImportSectionViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly LlmImportFileRow[];
  /** 取り直している間（「再読み込み」を押せなくする） */
  reloading: boolean;
  onReload: () => void;
  /** 「取り込む」を押した（ファイル名） */
  onImport: (fileName: string) => void;
  /** 取り込みのダイアログ（開いているときだけ） */
  dialog?: ReactNode;
};

// ファイルがないときの文言
const EMPTY_MESSAGE =
  '取り込めるファイルがありません。data\\llm-import に .gguf のファイルを置いて、「再読み込み」を押してください。';

// 「ファイルから取り込む」の区画の表示（12_screen_chat.md の「8.」）
export default function LlmImportSectionView(props: LlmImportSectionViewProps) {
  const columns: readonly TableColumn<LlmImportFileRow>[] = [
    { key: 'fileName', header: 'ファイル名', render: (row) => row.fileName },
    { key: 'size', header: 'サイズ', render: (row) => row.size },
    { key: 'modifiedAt', header: '更新日時', render: (row) => row.modifiedAt },
    {
      key: 'actions',
      header: '操作',
      render: (row) => (
        <Button
          onClick={() => props.onImport(row.fileName)}
          aria-label={`${row.fileName}を取り込む`}
        >
          取り込む
        </Button>
      ),
    },
  ];

  return (
    <section className="admin-section" aria-labelledby="llm-import-heading">
      <h2 id="llm-import-heading">ファイルから取り込む</h2>
      <div className="page-actions">
        <Button icon="refresh" onClick={props.onReload} disabled={props.reloading}>
          再読み込み
        </Button>
      </div>
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="取り込めるファイルの一覧"
          columns={columns}
          rows={props.rows}
          rowKey={(row) => row.fileName}
          emptyMessage={EMPTY_MESSAGE}
        />
      )}
      {props.dialog}
    </section>
  );
}
