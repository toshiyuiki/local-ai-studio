import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeBaseDetailView, {
  type KnowledgeBaseDetailViewProps,
} from '../../../../src/pages/admin/knowledge-bases/KnowledgeBaseDetailView';

type BasicProps = NonNullable<KnowledgeBaseDetailViewProps['basic']>;

function basicProps(patch: Partial<BasicProps> = {}): BasicProps {
  return {
    name: '社内規程',
    description: '説明',
    fieldErrors: {},
    canSave: false,
    saving: false,
    message: null,
    onNameChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onSave: vi.fn(),
    ...patch,
  };
}

function renderView(props: Partial<KnowledgeBaseDetailViewProps> = {}) {
  const viewProps: KnowledgeBaseDetailViewProps = {
    status: null,
    onReload: vi.fn(),
    basic: basicProps(),
    archive: {
      archived: false,
      busy: false,
      message: null,
      onArchive: vi.fn(),
      onUnarchive: vi.fn(),
    },
    documentsSection: <section aria-label="文書の区画">文書の区画</section>,
    confirm: null,
    ...props,
  };
  render(
    <MemoryRouter>
      <KnowledgeBaseDetailView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('KnowledgeBaseDetailView', () => {
  it('基本の情報・文書・アーカイブの順に並べる', () => {
    renderView();

    expect(screen.getByRole('heading', { level: 1, name: 'ナレッジの詳細' })).toBeInTheDocument();
    expect(screen.getByLabelText('名称')).toHaveValue('社内規程');
    expect(screen.getByLabelText('説明')).toHaveValue('説明');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['基本の情報', 'アーカイブ']);
    const basic = screen.getByRole('heading', { name: '基本の情報' });
    const documents = screen.getByText('文書の区画');
    const archive = screen.getByRole('heading', { name: 'アーカイブ' });
    expect(basic.compareDocumentPosition(documents)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(documents.compareDocumentPosition(archive)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('link', { name: 'ナレッジの一覧へ戻る' })).toHaveAttribute(
      'href',
      '/admin/knowledge-bases',
    );
  });

  it('入力・保存・アーカイブで props の関数を呼ぶ', async () => {
    const props = renderView({
      basic: basicProps({ canSave: true }),
    });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('名称'), 'X');
    await user.click(screen.getByRole('button', { name: '保存する' }));
    await user.click(screen.getByRole('button', { name: 'アーカイブする' }));

    expect(props.basic?.onNameChange).toHaveBeenCalledWith('社内規程X');
    expect(props.basic?.onSave).toHaveBeenCalled();
    expect(props.archive?.onArchive).toHaveBeenCalled();
  });

  it('変えていないときは「保存する」を押せない', () => {
    renderView();
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });

  it('アーカイブ済みのときは、上にお知らせを出し、ボタンを「アーカイブを解除する」にする', async () => {
    const onUnarchive = vi.fn();
    renderView({
      archive: { archived: true, busy: false, message: null, onArchive: vi.fn(), onUnarchive },
    });
    const user = userEvent.setup();

    expect(screen.getByText('このナレッジはアーカイブされています')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'アーカイブを解除する' }));
    expect(onUnarchive).toHaveBeenCalled();
  });

  it('見つからないときは「ナレッジが見つかりません」と一覧へのリンクを出す', () => {
    renderView({ status: { kind: 'notFound' }, basic: null, archive: null });

    expect(screen.getByRole('alert')).toHaveTextContent('ナレッジが見つかりません');
    expect(screen.getByRole('link', { name: 'ナレッジの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/knowledge-bases',
    );
    expect(screen.queryByText('文書の区画')).not.toBeInTheDocument();
  });

  it('確認のダイアログを出す', () => {
    renderView({
      confirm: {
        title: 'ナレッジをアーカイブする',
        message:
          'このナレッジは RAG チャットで使えなくなります。文書は残り、解除すれば元に戻ります',
        confirmLabel: 'アーカイブする',
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByRole('dialog', { name: 'ナレッジをアーカイブする' })).toHaveTextContent(
      'このナレッジは RAG チャットで使えなくなります',
    );
  });
});
