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
    onReload: vi.fn(),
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
  it('LLM の一覧と、モデルの追加・削除の方法を表示する', () => {
    renderView();

    expect(screen.getByRole('heading', { level: 1, name: 'LLM' })).toBeInTheDocument();
    expect(screen.getByText('scripts/setup-models.ps1')).toBeInTheDocument();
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
    ]);
    const cells = within(table)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(['qwen2.5:0.5b', '494.03M', '379.4 MB', '2026-11-12 23:24', '2']);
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
