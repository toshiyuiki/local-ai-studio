import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectDetailView, {
  type ProjectArchiveSectionProps,
  type ProjectDetailViewProps,
} from '../../../../src/pages/admin/projects/ProjectDetailView';

function archiveProps(archived: boolean): ProjectArchiveSectionProps {
  return { archived, busy: false, message: null, onArchive: vi.fn(), onUnarchive: vi.fn() };
}

function renderView(overrides: Partial<ProjectDetailViewProps> = {}) {
  const props: ProjectDetailViewProps = {
    status: null,
    onReload: vi.fn(),
    basic: {
      name: 'サンプルプロジェクト',
      description: '説明',
      features: [
        { key: 'chat', label: 'チャット', checked: true },
        { key: 'image', label: '画像生成', checked: false },
        { key: 'rag', label: 'RAG', checked: false },
      ],
      fieldErrors: {},
      canSave: true,
      saving: false,
      message: null,
      onNameChange: vi.fn(),
      onDescriptionChange: vi.fn(),
      onFeatureChange: vi.fn(),
      onSave: vi.fn(),
    },
    archive: archiveProps(false),
    members: {
      status: null,
      rows: [
        {
          userId: 2,
          displayName: '山田',
          loginId: 'yamada',
          role: '一般',
          status: '有効',
          joinedAt: '2026-11-13 10:00',
        },
      ],
      message: null,
      onReload: vi.fn(),
      onAdd: vi.fn(),
      onRemove: vi.fn(),
    },
    confirm: null,
    ...overrides,
  };
  render(
    <MemoryRouter>
      <ProjectDetailView {...props} />
    </MemoryRouter>,
  );
  return { props, user: userEvent.setup() };
}

describe('ProjectDetailView', () => {
  it('区画を 2 列のグリッドに、基本の情報・メンバー・利用できる…・アーカイブの順で並べる', () => {
    const section = (heading: string) => (
      <section className="admin-section">
        <h2>{heading}</h2>
      </section>
    );
    renderView({
      archive: archiveProps(true),
      llmModelsSection: section('利用できる LLM'),
      knowledgeBasesSection: section('利用できるナレッジ'),
      imageModelsSection: section('利用できる画像生成モデル'),
      lorasSection: section('利用できる LoRA'),
      imageLibrariesSection: section('利用できる画像ライブラリ'),
    });

    const grid = document.querySelector('.project-detail__grid');
    expect(grid).not.toBeNull();
    // カードの CSS（.project-detail__grid > .admin-section）が効くように、区画はグリッドのすぐ下に置く
    const children = Array.from((grid as HTMLElement).children);
    expect(children).toHaveLength(8);
    expect(children.every((child) => child.classList.contains('admin-section'))).toBe(true);
    // 「アーカイブされています」のお知らせは、グリッドの外（上）に出す
    const notice = screen.getByText('このプロジェクトはアーカイブされています');
    expect(grid?.contains(notice)).toBe(false);
    expect(notice.compareDocumentPosition(grid as HTMLElement)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const headings = within(grid as HTMLElement)
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      '基本の情報',
      'メンバー',
      '利用できる LLM',
      '利用できるナレッジ',
      '利用できる画像生成モデル',
      '利用できる LoRA',
      '利用できる画像ライブラリ',
      'アーカイブ',
    ]);
  });

  it('「利用できる LLM」「利用できるナレッジ」の区画を、基本の情報とアーカイブの間に、この順で置く', () => {
    renderView({
      llmModelsSection: <p>LLM の区画</p>,
      knowledgeBasesSection: <p>ナレッジの区画</p>,
    });

    const basic = screen.getByRole('heading', { name: '基本の情報' });
    const llm = screen.getByText('LLM の区画');
    const knowledge = screen.getByText('ナレッジの区画');
    const archive = screen.getByRole('heading', { name: 'アーカイブ' });
    expect(basic.compareDocumentPosition(llm)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(llm.compareDocumentPosition(knowledge)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(knowledge.compareDocumentPosition(archive)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('「利用できる画像ライブラリ」の区画を、「利用できる LoRA」とアーカイブの間に置く', () => {
    renderView({
      lorasSection: <p>LoRA の区画</p>,
      imageLibrariesSection: <p>画像ライブラリの区画</p>,
    });

    const loras = screen.getByText('LoRA の区画');
    const imageLibraries = screen.getByText('画像ライブラリの区画');
    const archive = screen.getByRole('heading', { name: 'アーカイブ' });
    expect(loras.compareDocumentPosition(imageLibraries)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(imageLibraries.compareDocumentPosition(archive)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('基本の情報・アーカイブ・メンバーの区画を表示する', () => {
    renderView();

    expect(screen.getByLabelText('名称')).toHaveValue('サンプルプロジェクト');
    expect(screen.getByRole('checkbox', { name: 'チャット' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'アーカイブする' })).toBeInTheDocument();
    expect(screen.queryByText('このプロジェクトはアーカイブされています')).not.toBeInTheDocument();
    const members = screen.getByRole('table', { name: 'メンバー' });
    expect(
      within(members)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['表示名', 'ログイン ID', 'ロール', '状態', '追加した日時', '操作']);
  });

  it('保存・アーカイブ・メンバーの追加・外すで、props の関数が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.click(screen.getByRole('button', { name: '保存する' }));
    await user.click(screen.getByRole('button', { name: 'アーカイブする' }));
    await user.click(screen.getByRole('button', { name: 'メンバーを追加' }));
    await user.click(screen.getByRole('button', { name: '山田を外す' }));

    expect(props.basic?.onSave).toHaveBeenCalledTimes(1);
    expect(props.archive?.onArchive).toHaveBeenCalledTimes(1);
    expect(props.members?.onAdd).toHaveBeenCalledTimes(1);
    expect(props.members?.onRemove).toHaveBeenCalledWith(2);
  });

  it('アーカイブ済みのときは、画面の上に表示し、ボタンを「アーカイブを解除する」にする', async () => {
    const archive = archiveProps(true);
    const { user } = renderView({ archive });

    expect(screen.getByText('このプロジェクトはアーカイブされています')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'アーカイブする' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'アーカイブを解除する' }));
    expect(archive.onUnarchive).toHaveBeenCalledTimes(1);
  });

  it('見つからないときは「プロジェクトが見つかりません」と一覧へのリンク', () => {
    renderView({ status: { kind: 'notFound' }, basic: null, archive: null, members: null });

    expect(screen.getByRole('alert')).toHaveTextContent('プロジェクトが見つかりません');
    expect(screen.getByRole('link', { name: 'プロジェクトの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/projects',
    );
  });
});
