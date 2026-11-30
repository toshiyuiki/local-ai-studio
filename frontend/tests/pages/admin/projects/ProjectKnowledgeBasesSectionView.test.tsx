import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectKnowledgeBasesSectionView, {
  type ProjectKnowledgeBasesSectionViewProps,
} from '../../../../src/pages/admin/projects/ProjectKnowledgeBasesSectionView';

function renderView(props: Partial<ProjectKnowledgeBasesSectionViewProps> = {}) {
  const viewProps: ProjectKnowledgeBasesSectionViewProps = {
    status: null,
    notices: [],
    knowledgeBases: [
      { id: 1, label: '社内規程', checked: false },
      { id: 2, label: '古い規程（アーカイブ済み）', checked: true },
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
      <ProjectKnowledgeBasesSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ProjectKnowledgeBasesSectionView', () => {
  it('ナレッジをチェックボックスで並べ、押すと onChange を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    expect(screen.getByRole('heading', { name: '利用できるナレッジ' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '社内規程' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '古い規程（アーカイブ済み）' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: '社内規程' }));

    expect(props.onChange).toHaveBeenCalledWith(1, true);
  });

  it('保存できるときだけ「保存する」を押せる', async () => {
    const props = renderView({ canSave: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.onSave).toHaveBeenCalled();
  });

  it('保存できないとき・保存中は「保存する」を押せない', () => {
    renderView({ saving: true });
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
  });

  it('ナレッジがないときは「ナレッジがありません」と、ナレッジの一覧へのリンクを出す', () => {
    renderView({ knowledgeBases: [] });

    expect(screen.getByText('ナレッジがありません')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ナレッジの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/knowledge-bases',
    );
  });

  it('注意とメッセージを出す', () => {
    renderView({
      notices: ['RAG が無効のため、メンバーはこのナレッジを使えません'],
      message: { kind: 'error', text: 'アーカイブしたナレッジは割り当てられません：古い規程' },
    });

    expect(
      screen.getByText('RAG が無効のため、メンバーはこのナレッジを使えません'),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'アーカイブしたナレッジは割り当てられません：古い規程',
    );
  });

  it('読み込み中は、チェックボックスを出さない', () => {
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
