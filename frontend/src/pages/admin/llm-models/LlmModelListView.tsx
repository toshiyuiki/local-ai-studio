import type { ReactNode } from 'react';
import Button from '../../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import Table, { type TableColumn } from '../../../components/ui/Table';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行 */
export type LlmModelListRow = {
  name: string;
  /** 「494.03M」。ないときは「ー」 */
  parameterSize: string;
  /** 「379.4 MB」の形 */
  size: string;
  /** Ollama に入れた日時（「2026-11-13 10:00」の形） */
  modifiedAt: string;
  /** 許可しているプロジェクトの数 */
  projectCount: number;
};

export type LlmModelListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly LlmModelListRow[];
  /** 表の上に出すお知らせ（削除・取り込みの結果。なければ null） */
  message: FormMessage | null;
  onReload: () => void;
  /** 「削除」を押した（名前） */
  onDelete: (name: string) => void;
  /** 削除の確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
  /** 「ファイルから取り込む」の区画（Page が組み立てて渡す） */
  importSection?: ReactNode;
};

// LLM の一覧の表示（/admin/llm-models。12_screen_chat.md の「2.」「8.」）
export default function LlmModelListView(props: LlmModelListViewProps) {
  const columns: readonly TableColumn<LlmModelListRow>[] = [
    { key: 'name', header: 'モデル名', render: (row) => row.name },
    { key: 'parameterSize', header: 'パラメータ数', render: (row) => row.parameterSize },
    { key: 'size', header: 'サイズ', render: (row) => row.size },
    { key: 'modifiedAt', header: '更新日時', render: (row) => row.modifiedAt },
    { key: 'projectCount', header: '許可しているプロジェクト', render: (row) => row.projectCount },
    {
      key: 'actions',
      header: '操作',
      render: (row) => (
        <Button
          variant="danger"
          onClick={() => props.onDelete(row.name)}
          aria-label={`${row.name}を削除`}
          icon="delete"
        >
          削除
        </Button>
      ),
    },
  ];

  return (
    <section>
      <h1>LLM</h1>
      <p>
        GGUF のファイルを <code>data\llm-import</code>{' '}
        に置くと、下の「ファイルから取り込む」に出ます。取り込んだあと、置いたファイルは消してかまいません。
      </p>
      <p>
        Ollama のサイトのモデルは、<code>scripts/setup-models.ps1</code> か <code>ollama pull</code>{' '}
        でも入れられます。
      </p>
      <OptionalMessage message={props.message} />
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="LLM の一覧"
          columns={columns}
          rows={props.rows}
          rowKey={(row) => row.name}
          emptyMessage="LLM がありません"
        />
      )}
      {props.importSection}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
