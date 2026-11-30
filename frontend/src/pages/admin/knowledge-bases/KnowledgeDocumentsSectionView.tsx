import { useRef } from 'react';
import Button from '../../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import StatusText from '../../../components/ui/StatusText';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import type { KnowledgeDocumentRow } from './knowledgeDocuments';

/** ファイルごとの登録の結果 */
export type DocumentUploadResult = {
  /** 結果を区別する値（同じ名前のファイルを選んでも重ならないように、選んだ順の番号） */
  key: number;
  kind: 'success' | 'error';
  /** 「○○：登録しました」「○○：（理由）」 */
  text: string;
};

export type KnowledgeDocumentsSectionViewProps = {
  /** 文書の一覧の取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly KnowledgeDocumentRow[];
  /** 表の上に出すメッセージ（削除・やり直しの結果） */
  message: FormMessage | null;
  /** ファイルごとの登録の結果（選んだ順） */
  uploadResults: readonly DocumentUploadResult[];
  /** ファイルを送っている間か（「文書を追加」を押せなくする） */
  uploading: boolean;
  /** やり直しを送っている間か（「やり直す」を押せなくする） */
  retrying: boolean;
  onReload: () => void;
  /** ファイルを選んだとき（選んだ順） */
  onFilesSelected: (files: File[]) => void;
  onDelete: (documentId: number) => void;
  onRetry: (documentId: number) => void;
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

// ナレッジの詳細の「文書」の区画の表示（文書の表と、文書の追加）
export default function KnowledgeDocumentsSectionView(props: KnowledgeDocumentsSectionViewProps) {
  // ファイルを選ぶ欄は隠しておき、「文書を追加」ボタンで開く（表示のための DOM の操作）
  const fileInputRef = useRef<HTMLInputElement>(null);

  const columns: readonly TableColumn<KnowledgeDocumentRow>[] = [
    { key: 'name', header: '名前', render: (row) => row.name },
    { key: 'charCount', header: '文字数', render: (row) => row.charCount },
    { key: 'chunkCount', header: 'チャンク数', render: (row) => row.chunkCount },
    {
      key: 'status',
      header: '状態',
      render: (row) => (
        <>
          <StatusText tone={row.statusTone}>{row.status}</StatusText>
          {row.errorMessage && <div className="form-note">{row.errorMessage}</div>}
        </>
      ),
    },
    { key: 'createdAt', header: '登録日時', render: (row) => row.createdAt },
    {
      key: 'actions',
      header: '操作',
      render: (row) => (
        <div className="table__actions">
          <Button
            variant="danger"
            onClick={() => props.onDelete(row.id)}
            aria-label={`${row.name}を削除`}
            icon="delete"
          >
            削除
          </Button>
          {row.canRetry && (
            <Button
              onClick={() => props.onRetry(row.id)}
              disabled={props.retrying}
              aria-label={`${row.name}をやり直す`}
            >
              やり直す
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <section className="admin-section" aria-labelledby="knowledge-documents-heading">
      <h2 id="knowledge-documents-heading">文書</h2>
      <div className="page-actions">
        <Button
          variant="primary"
          onClick={() => fileInputRef.current?.click()}
          disabled={props.uploading}
          icon={props.uploading ? undefined : 'add'}
        >
          {props.uploading ? '登録中…' : '文書を追加'}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md"
          multiple
          hidden
          aria-label="登録するファイル"
          data-testid="document-file-input"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            // 同じファイルを続けて選べるように、選んだ値を消す
            e.target.value = '';
            if (files.length > 0) props.onFilesSelected(files);
          }}
        />
      </div>
      <OptionalMessage message={props.message} />
      {props.uploadResults.length > 0 && (
        <ul className="upload-results" aria-label="文書の登録の結果" aria-live="polite">
          {props.uploadResults.map((result) => (
            <li
              key={result.key}
              className={result.kind === 'success' ? 'text-success' : 'text-danger'}
            >
              {result.text}
            </li>
          ))}
        </ul>
      )}
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="文書"
          columns={columns}
          rows={props.rows}
          rowKey={(row) => row.id}
          emptyMessage="文書がありません"
        />
      )}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
