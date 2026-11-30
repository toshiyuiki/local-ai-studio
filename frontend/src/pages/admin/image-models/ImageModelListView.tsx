import Table, { type TableColumn } from '../../../components/ui/Table';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 一覧の行（画像生成モデル・LoRA で共通） */
export type ImageModelListRow = {
  /** ComfyUI のファイル名 */
  name: string;
  /** 許可しているプロジェクトの数 */
  projectCount: number;
};

/** 1つの表の値 */
export type ImageModelTableProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly ImageModelListRow[];
  onReload: () => void;
};

export type ImageModelListViewProps = {
  imageModels: ImageModelTableProps;
  loras: ImageModelTableProps;
};

const COLUMNS: readonly TableColumn<ImageModelListRow>[] = [
  { key: 'name', header: '名前', render: (row) => row.name },
  { key: 'projectCount', header: '許可しているプロジェクト', render: (row) => row.projectCount },
];

/** 表と、その見出し（503 などのときは、表ごとにエラーと「再読み込み」を出す） */
function ImageModelTable({
  id,
  heading,
  tableLabel,
  emptyMessage,
  table,
}: {
  id: string;
  heading: string;
  tableLabel: string;
  emptyMessage: string;
  table: ImageModelTableProps;
}) {
  return (
    <section className="admin-section" aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      {table.status ? (
        <LoadStatusView status={table.status} onReload={table.onReload} />
      ) : (
        <Table
          label={tableLabel}
          columns={COLUMNS}
          rows={table.rows}
          rowKey={(row) => row.name}
          emptyMessage={emptyMessage}
        />
      )}
    </section>
  );
}

// 画像生成モデル・LoRA の一覧の表示（/admin/image-models。14_screen_image.md の「2.」）
export default function ImageModelListView(props: ImageModelListViewProps) {
  return (
    <section>
      <h1>画像生成モデル</h1>
      <p>
        モデル・LoRA の追加・削除は、<code>data/comfyui/models/checkpoints</code>・
        <code>data/comfyui/models/loras</code> にファイルを置くか、
        <code>scripts/setup-models.ps1</code> で行います。
      </p>
      <ImageModelTable
        id="image-models-heading"
        heading="画像生成モデル"
        tableLabel="画像生成モデルの一覧"
        emptyMessage="画像生成モデルがありません"
        table={props.imageModels}
      />
      <ImageModelTable
        id="loras-heading"
        heading="LoRA"
        tableLabel="LoRA の一覧"
        emptyMessage="LoRA がありません"
        table={props.loras}
      />
    </section>
  );
}
