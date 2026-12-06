import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectAssignmentSectionView, {
  type ProjectAssignmentSectionViewProps,
} from '../../../../src/pages/admin/projects/ProjectAssignmentSectionView';
import {
  ASSIGNMENT_TEXTS,
  type AssignmentKind,
} from '../../../../src/pages/admin/projects/projectAssignments';

function renderView(
  props: Partial<ProjectAssignmentSectionViewProps> = {},
  kind: AssignmentKind = 'knowledgeBases',
) {
  const viewProps: ProjectAssignmentSectionViewProps = {
    texts: ASSIGNMENT_TEXTS[kind],
    status: null,
    notices: [],
    items: [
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
      <ProjectAssignmentSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ProjectAssignmentSectionView', () => {
  describe.each([
    {
      kind: 'knowledgeBases' as const,
      heading: '利用できるナレッジ',
      legend: '割り当てるナレッジ',
      checkboxName: 'knowledge_base_1',
      empty: 'ナレッジがありません',
      link: 'ナレッジの一覧へ',
      href: '/admin/knowledge-bases',
    },
    {
      kind: 'imageLibraries' as const,
      heading: '利用できる画像ライブラリ',
      legend: '割り当てる画像ライブラリ',
      checkboxName: 'image_library_1',
      empty: '画像ライブラリがありません',
      link: '画像ライブラリの一覧へ',
      href: '/admin/image-libraries',
    },
  ])('$kind', ({ kind, heading, legend, checkboxName, empty, link, href }) => {
    it('見出し・並びの見出し・チェックボックスの name は区画ごとの文言にする', () => {
      renderView({}, kind);

      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
      expect(screen.getByRole('region', { name: heading })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: legend })).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: '社内規程' })).toHaveAttribute(
        'name',
        checkboxName,
      );
    });

    it('並べるものがないときは、その旨と一覧へのリンクを出す', () => {
      renderView({ items: [] }, kind);

      expect(screen.getByText(empty)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', href);
    });
  });

  it('チェックボックスで並べ、押すと onChange を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    expect(screen.getByRole('checkbox', { name: '社内規程' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '古い規程（アーカイブ済み）' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: '社内規程' }));
    await user.click(screen.getByRole('checkbox', { name: '古い規程（アーカイブ済み）' }));

    expect(props.onChange).toHaveBeenCalledWith(1, true);
    expect(props.onChange).toHaveBeenCalledWith(2, false);
  });

  it('保存できるときだけ「保存する」を押せる', async () => {
    const props = renderView({ canSave: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.onSave).toHaveBeenCalled();
  });

  it('変えていないときは保存できない', () => {
    renderView();
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });

  it('保存中は「保存する」を押せない', () => {
    renderView({ saving: true });
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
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
