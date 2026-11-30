import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeDocumentsSectionView, {
  type KnowledgeDocumentsSectionViewProps,
} from '../../../../src/pages/admin/knowledge-bases/KnowledgeDocumentsSectionView';
import type { KnowledgeDocumentRow } from '../../../../src/pages/admin/knowledge-bases/knowledgeDocuments';
import { iconNames } from '../../../helpers/icons';

const READY_ROW: KnowledgeDocumentRow = {
  id: 5,
  name: '就業規則.md',
  charCount: '12,034',
  chunkCount: '38',
  status: '完了',
  statusTone: 'success',
  errorMessage: null,
  createdAt: '2026-11-19 10:00',
  canRetry: false,
};

const ERROR_ROW: KnowledgeDocumentRow = {
  id: 6,
  name: '経費.txt',
  charCount: '100',
  chunkCount: 'ー',
  status: 'エラー',
  statusTone: 'danger',
  errorMessage: 'Ollama に接続できません',
  createdAt: '2026-11-19 10:05',
  canRetry: true,
};

function renderView(props: Partial<KnowledgeDocumentsSectionViewProps> = {}) {
  const viewProps: KnowledgeDocumentsSectionViewProps = {
    status: null,
    rows: [READY_ROW, ERROR_ROW],
    message: null,
    uploadResults: [],
    uploading: false,
    retrying: false,
    onReload: vi.fn(),
    onFilesSelected: vi.fn(),
    onDelete: vi.fn(),
    onRetry: vi.fn(),
    confirm: null,
    ...props,
  };
  render(
    <MemoryRouter>
      <KnowledgeDocumentsSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('KnowledgeDocumentsSectionView', () => {
  it('文書の表：列の見出しと、エラーのときの理由・「やり直す」を出す', () => {
    renderView();

    const table = screen.getByRole('table', { name: '文書' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['名前', '文字数', 'チャンク数', '状態', '登録日時', '操作']);
    const [, readyRow, errorRow] = within(table).getAllByRole('row');
    expect(
      within(readyRow)
        .getAllByRole('cell')
        .map((td) => td.textContent)
        .slice(0, 5),
    ).toEqual(['就業規則.md', '12,034', '38', '完了', '2026-11-19 10:00']);
    expect(within(readyRow).queryByRole('button', { name: /やり直す/ })).not.toBeInTheDocument();
    expect(within(errorRow).getByText('Ollama に接続できません')).toBeInTheDocument();
    // 状態の文字には色を付ける（03_ui_policy.md の「4.」）
    expect(within(readyRow).getByText('完了')).toHaveClass('text-success');
    expect(within(errorRow).getByText('エラー')).toHaveClass('text-danger');
    expect(within(errorRow).getByRole('button', { name: '経費.txtをやり直す' })).toBeEnabled();
  });

  it('「削除」「やり直す」で props の関数を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '就業規則.mdを削除' }));
    await user.click(screen.getByRole('button', { name: '経費.txtをやり直す' }));

    expect(props.onDelete).toHaveBeenCalledWith(5);
    expect(props.onRetry).toHaveBeenCalledWith(6);
  });

  it('やり直しを送っている間は「やり直す」を押せない', () => {
    renderView({ retrying: true });
    expect(screen.getByRole('button', { name: '経費.txtをやり直す' })).toBeDisabled();
  });

  it('文書がないときは「文書がありません」', () => {
    renderView({ rows: [] });
    expect(screen.getByText('文書がありません')).toBeInTheDocument();
  });

  it('ファイルを選ぶ欄は .txt・.md を複数選べ、選んだファイルを onFilesSelected に渡す', async () => {
    const props = renderView();
    const user = userEvent.setup();
    const input = screen.getByLabelText<HTMLInputElement>('登録するファイル');
    const files = [new File(['a'], 'a.md'), new File(['b'], 'b.txt')];

    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', '.txt,.md');
    expect(input.multiple).toBe(true);
    await user.upload(input, files);

    expect(props.onFilesSelected).toHaveBeenCalledWith(files);
  });

  it('「文書を追加」を押すと、ファイルを選ぶ欄を開く', async () => {
    renderView();
    const user = userEvent.setup();
    const input = screen.getByLabelText<HTMLInputElement>('登録するファイル');
    const click = vi.spyOn(input, 'click');

    await user.click(screen.getByRole('button', { name: '文書を追加' }));

    expect(click).toHaveBeenCalled();
  });

  it('ファイルを選ばなかったときは onFilesSelected を呼ばない', () => {
    const props = renderView();
    fireEvent.change(screen.getByLabelText('登録するファイル'), { target: { files: [] } });
    expect(props.onFilesSelected).not.toHaveBeenCalled();
  });

  it('「文書を追加」には add のアイコンを出す', () => {
    renderView();
    expect(iconNames(screen.getByRole('button', { name: '文書を追加' }))).toEqual(['add']);
  });

  it('送っている間は「文書を追加」を押せない。アイコンは出さない（文言だけ「登録中…」）', () => {
    renderView({ uploading: true });
    const uploading = screen.getByRole('button', { name: '登録中…' });
    expect(uploading).toBeDisabled();
    expect(iconNames(uploading)).toEqual([]);
  });

  it('ファイルごとの登録の結果と、メッセージを表の上に出す', () => {
    renderView({
      message: { kind: 'error', text: 'エラーになった文書だけやり直せます' },
      uploadResults: [
        { key: 0, kind: 'success', text: 'a.md：登録しました' },
        { key: 1, kind: 'error', text: 'b.pdf：.txt と .md のファイルだけ登録できます' },
      ],
    });

    expect(screen.getByRole('alert')).toHaveTextContent('エラーになった文書だけやり直せます');
    const results = screen.getByRole('list', { name: '文書の登録の結果' });
    expect(
      within(results)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['a.md：登録しました', 'b.pdf：.txt と .md のファイルだけ登録できます']);
    const table = screen.getByRole('table', { name: '文書' });
    expect(results.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('確認のダイアログを出す', () => {
    renderView({
      confirm: {
        title: '文書を削除する',
        message: '「就業規則.md」を削除します。過去の RAG の回答の根拠は残ります',
        confirmLabel: '削除する',
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByRole('dialog', { name: '文書を削除する' })).toHaveTextContent(
      '「就業規則.md」を削除します',
    );
  });
});
