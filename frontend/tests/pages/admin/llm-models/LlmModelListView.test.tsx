import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import LlmModelListView, {
  type LlmModelListViewProps,
} from '../../../../src/pages/admin/llm-models/LlmModelListView';

function renderView(props: Partial<LlmModelListViewProps> = {}) {
  const viewProps: LlmModelListViewProps = {
    status: null,
    rows: [
      {
        name: 'qwen2.5:0.5b',
        parameterSize: '494.03M',
        size: '379.4 MB',
        modifiedAt: '2026-11-12 23:24',
        projectCount: 2,
      },
    ],
    message: null,
    onReload: vi.fn(),
    onDelete: vi.fn(),
    confirm: null,
    ...props,
  };
  render(
    <MemoryRouter>
      <LlmModelListView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('LlmModelListView', () => {
  it('LLM の一覧と、モデルの入れ方の案内を表示する', () => {
    renderView({ importSection: <p>取り込みの区画</p> });

    expect(screen.getByRole('heading', { level: 1, name: 'LLM' })).toBeInTheDocument();
    expect(screen.getByText('data\\llm-import')).toBeInTheDocument();
    expect(screen.getByText('scripts/setup-models.ps1')).toBeInTheDocument();
    expect(screen.getByText('ollama pull')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'LLM の一覧' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    expect(headers).toEqual([
      'モデル名',
      'パラメータ数',
      'サイズ',
      '更新日時',
      '許可しているプロジェクト',
      '操作',
    ]);
    const cells = within(table)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(['qwen2.5:0.5b', '494.03M', '379.4 MB', '2026-11-12 23:24', '2', '削除']);
    // Page が渡した取り込みの区画を、表の下に出す
    expect(screen.getByText('取り込みの区画')).toBeInTheDocument();
  });

  it('「削除」を押すと、その LLM の名前を渡す', async () => {
    const props = renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'qwen2.5:0.5bを削除' }));

    expect(props.onDelete).toHaveBeenCalledWith('qwen2.5:0.5b');
  });

  it('お知らせと、削除の確認のダイアログを出す', () => {
    renderView({
      message: { kind: 'success', text: '「qwen2.5:0.5b」を削除しました' },
      confirm: {
        title: 'LLM の削除',
        message: '「qwen2.5:0.5b」を Ollama から削除しますか？',
        confirmLabel: '削除する',
        danger: true,
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByText('「qwen2.5:0.5b」を削除しました')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'LLM の削除' })).toHaveTextContent(
      '「qwen2.5:0.5b」を Ollama から削除しますか？',
    );
  });

  it('LLM がないときは「LLM がありません」', () => {
    renderView({ rows: [] });
    expect(screen.getByText('LLM がありません')).toBeInTheDocument();
  });

  it('エラーのときはメッセージと「再読み込み」を出す', async () => {
    const props = renderView({
      status: { kind: 'error', message: 'Ollama に接続できません（503）' },
    });
    const user = userEvent.setup();

    expect(screen.getByText('Ollama に接続できません（503）')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '再読み込み' }));

    expect(props.onReload).toHaveBeenCalled();
  });
});
