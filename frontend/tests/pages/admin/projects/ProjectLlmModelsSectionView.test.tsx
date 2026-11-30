import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectLlmModelsSectionView, {
  type ProjectLlmModelsSectionViewProps,
} from '../../../../src/pages/admin/projects/ProjectLlmModelsSectionView';

function renderView(props: Partial<ProjectLlmModelsSectionViewProps> = {}) {
  const viewProps: ProjectLlmModelsSectionViewProps = {
    status: null,
    notices: [],
    models: [
      { name: 'gemma3:270m', label: 'gemma3:270m', checked: false },
      { name: 'old:1b', label: 'old:1b（Ollama にありません）', checked: true },
    ],
    canSave: false,
    saving: false,
    message: null,
    onReload: vi.fn(),
    onChange: vi.fn(),
    onSave: vi.fn(),
    ...props,
  };
  render(
    <MemoryRouter>
      <ProjectLlmModelsSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ProjectLlmModelsSectionView', () => {
  it('LLM をチェックボックスで並べ、押すと onChange を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    expect(screen.getByRole('heading', { name: '利用できる LLM' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'gemma3:270m' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'old:1b（Ollama にありません）' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'gemma3:270m' }));

    expect(props.onChange).toHaveBeenCalledWith('gemma3:270m', true);
  });

  it('保存できるときだけ「保存する」を押せる', async () => {
    const props = renderView({ canSave: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.onSave).toHaveBeenCalled();
  });

  it('保存できないときは「保存する」を押せない', () => {
    renderView();
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });

  it('注意とメッセージを出す', () => {
    renderView({
      notices: ['チャットと RAG が無効のため、メンバーはこの LLM を使えません'],
      message: { kind: 'success', text: '保存しました' },
    });

    expect(
      screen.getByText('チャットと RAG が無効のため、メンバーはこの LLM を使えません'),
    ).toBeInTheDocument();
    expect(screen.getByText('保存しました')).toBeInTheDocument();
  });

  it('LLM がないときは「LLM がありません」', () => {
    renderView({ models: [] });
    expect(screen.getByText('LLM がありません')).toBeInTheDocument();
  });

  it('取得中は「読み込み中…」を出し、チェックボックスを出さない', () => {
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
