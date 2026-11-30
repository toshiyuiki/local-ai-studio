import type { Key, ReactNode } from 'react';

/** 表の列 */
export type TableColumn<T> = {
  /** 列を区別する値 */
  key: string;
  /** 見出し */
  header: string;
  /** 行のデータから、セルの中身を作る */
  render: (row: T) => ReactNode;
};

export type TableProps<T> = {
  /** 表の名前（読み上げ用。aria-label） */
  label: string;
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  /** 行を区別する値 */
  rowKey: (row: T) => Key;
  /** 行がないときの文言（「ユーザーがいません」など） */
  emptyMessage: string;
  /**
   * 表の下に出す行（合計など。列は rows と同じ。省略・null のときは出さない）。
   * 最初のセルは行の見出し（th scope="row"）にする
   */
  footer?: T | null;
};

// 表。見出しの列と行を受け取り、行がないときは文言を出す
export default function Table<T>({
  label,
  columns,
  rows,
  rowKey,
  emptyMessage,
  footer,
}: TableProps<T>) {
  return (
    <table className="table" aria-label={label}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key} scope="col">
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td className="table__empty" colSpan={columns.length}>
              {emptyMessage}
            </td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.key}>{column.render(row)}</td>
              ))}
            </tr>
          ))
        )}
      </tbody>
      {footer != null && (
        <tfoot className="table__footer">
          <tr>
            {/* 最初のセルは行の見出し（「合計」など）にする */}
            {columns.map((column, index) =>
              index === 0 ? (
                <th key={column.key} scope="row">
                  {column.render(footer)}
                </th>
              ) : (
                <td key={column.key}>{column.render(footer)}</td>
              ),
            )}
          </tr>
        </tfoot>
      )}
    </table>
  );
}
