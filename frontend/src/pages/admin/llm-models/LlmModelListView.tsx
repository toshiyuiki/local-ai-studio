import Table, { type TableColumn } from '../../../components/ui/Table';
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
  onReload: () => void;
};

const COLUMNS: readonly TableColumn<LlmModelListRow>[] = [
  { key: 'name', header: 'モデル名', render: (row) => row.name },
  { key: 'parameterSize', header: 'パラメータ数', render: (row) => row.parameterSize },
  { key: 'size', header: 'サイズ', render: (row) => row.size },
  { key: 'modifiedAt', header: '更新日時', render: (row) => row.modifiedAt },
  { key: 'projectCount', header: '許可しているプロジェクト', render: (row) => row.projectCount },
];

// LLM の一覧の表示（/admin/llm-models）
export default function LlmModelListView(props: LlmModelListViewProps) {
  return (
    <section>
      <h1>LLM</h1>
      <p>
        モデルの追加・削除は、<code>scripts/setup-models.ps1</code> で行います。
      </p>
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Table
          label="LLM の一覧"
          columns={COLUMNS}
          rows={props.rows}
          rowKey={(row) => row.name}
          emptyMessage="LLM がありません"
        />
      )}
    </section>
  );
}
