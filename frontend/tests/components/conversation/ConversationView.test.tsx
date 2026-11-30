import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ConversationView, {
  type ConversationViewProps,
} from '../../../src/components/conversation/ConversationView';

function renderView(overrides: Partial<ConversationViewProps> = {}) {
  const props: ConversationViewProps = {
    status: null,
    newConversationPath: '/projects/1/chat',
    onReload: vi.fn(),
    newConversationTitle: 'チャット',
    header: { title: 'Docker の使い方', actionsEnabled: true },
    subtitle: null,
    pageError: null,
    messages: [
      { key: 'm1', role: 'user', content: '質問\n2行目', model: null, note: null, waiting: false },
      {
        key: 'm2',
        role: 'assistant',
        content: '答え',
        model: 'qwen2.5:0.5b',
        note: '（停止しました）',
        waiting: false,
      },
    ],
    emptyMessage: null,
    waitingMessage: '応答を待っています…',
    streamNotice: null,
    composer: {
      models: ['qwen2.5:0.5b'],
      model: 'qwen2.5:0.5b',
      input: '',
      inputError: null,
      sendError: null,
      canSend: false,
      generating: false,
      onModelChange: vi.fn(),
      onInputChange: vi.fn(),
      onSubmit: vi.fn(),
      onStop: vi.fn(),
    },
    composerUnavailableMessage:
      'このプロジェクトで使える LLM がありません。管理者に設定を依頼してください',
    onRename: vi.fn(),
    onDelete: vi.fn(),
    deleteConfirm: null,
    onDeleteConfirm: vi.fn(),
    onDeleteCancel: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter>
      <ConversationView {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('ConversationView', () => {
  it('タイトルと、メッセージ（応答にはモデル名と状態の文言）を表示する', () => {
    renderView();

    expect(screen.getByRole('heading', { level: 1, name: 'Docker の使い方' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'メッセージの一覧' });
    const [userItem, assistantItem] = within(list).getAllByRole('listitem');
    // 内容はそのままの文字列で表示する（改行もそのまま）
    expect(userItem.textContent).toBe('質問\n2行目');
    expect(userItem).toHaveClass('chat-message--user');
    expect(assistantItem).toHaveClass('chat-message--assistant');
    expect(assistantItem).toHaveTextContent('qwen2.5:0.5b答え（停止しました）');
  });

  it('「名前を変更」「削除」で props の関数を呼ぶ。押せないときは押せない', async () => {
    const user = userEvent.setup();
    const props = renderView();

    await user.click(screen.getByRole('button', { name: '名前を変更' }));
    await user.click(screen.getByRole('button', { name: '削除' }));
    expect(props.onRename).toHaveBeenCalledTimes(1);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
  });

  it('作成中は「名前を変更」「削除」を押せない', () => {
    renderView({ header: { title: 'x', actionsEnabled: false } });

    expect(screen.getByRole('button', { name: '名前を変更' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '削除' })).toBeDisabled();
  });

  it('新しい会話では、タイトルと操作を出さず、始め方の文言を出す', () => {
    renderView({
      header: null,
      messages: [],
      emptyMessage: 'メッセージを入力して会話を始めましょう',
    });

    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    expect(screen.getByText('メッセージを入力して会話を始めましょう')).toBeInTheDocument();
  });

  it('応答を待っているときは「応答を待っています…」', () => {
    renderView({
      messages: [
        { key: 'l', role: 'assistant', content: '', model: 'm', note: null, waiting: true },
      ],
    });

    expect(screen.getByText('応答を待っています…')).toBeInTheDocument();
  });

  it('応答の下の文言（error の detail など）を表示する', () => {
    renderView({ streamNotice: 'Ollama に接続できません' });

    expect(screen.getByRole('alert')).toHaveTextContent('Ollama に接続できません');
  });

  it('使える LLM がないときは、入力欄の代わりに文言を出す（過去のメッセージは見られる）', () => {
    renderView({ composer: null });

    expect(screen.queryByLabelText('メッセージ')).not.toBeInTheDocument();
    expect(
      screen.getByText('このプロジェクトで使える LLM がありません。管理者に設定を依頼してください'),
    ).toBeInTheDocument();
    expect(screen.getByText('答え')).toBeInTheDocument();
  });

  it('削除の確認のダイアログ', async () => {
    const user = userEvent.setup();
    const props = renderView({
      deleteConfirm: {
        message: '「Docker の使い方」を削除します。元に戻すことはできません',
        busy: false,
      },
    });

    const dialog = screen.getByRole('dialog', { name: '会話を削除' });
    expect(dialog).toHaveTextContent('「Docker の使い方」を削除します。元に戻すことはできません');
    await user.click(within(dialog).getByRole('button', { name: '削除する' }));
    expect(props.onDeleteConfirm).toHaveBeenCalledTimes(1);
  });

  it('読み込み中・見つからない・エラーの表示', async () => {
    const user = userEvent.setup();
    renderView({ status: { kind: 'notFound' } });
    expect(screen.getByRole('heading', { name: '会話が見つかりません' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '新しい会話を始める' })).toHaveAttribute(
      'href',
      '/projects/1/chat',
    );

    const props = renderView({
      status: { kind: 'error', message: '会話を読み込めませんでした（500）' },
    });
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('新しい会話の見出しと、タイトルの下の文言（RAG の「ナレッジ：○○」）', () => {
    renderView({ header: null, newConversationTitle: 'RAG' });
    expect(screen.getByRole('heading', { name: 'RAG' })).toBeInTheDocument();

    renderView({ subtitle: 'ナレッジ：社内規程' });
    expect(screen.getByText('ナレッジ：社内規程')).toBeInTheDocument();
  });

  it('RAG の応答の根拠：最初は閉じていて、開くと「[順位] 文書名」とチャンクを出す', async () => {
    const user = userEvent.setup();
    renderView({
      messages: [
        {
          key: 'm2',
          role: 'assistant',
          content: '25日です',
          model: 'qwen2.5:0.5b',
          note: null,
          waiting: false,
          sources: {
            kind: 'list',
            summary: '参考にした文書（2件）',
            items: [
              { key: 's1', title: '[1] 経費精算.md', content: '締め日は\n毎月25日' },
              { key: 's2', title: '[2] 旧規程.md（削除済み）', content: '古い規程' },
            ],
          },
        },
      ],
    });

    const summary = screen.getByText('参考にした文書（2件）');
    const details = summary.closest('details');
    expect(details).not.toHaveAttribute('open');
    await user.click(summary);
    expect(details).toHaveAttribute('open');
    expect(screen.getByText('[1] 経費精算.md')).toBeInTheDocument();
    expect(screen.getByText('[2] 旧規程.md（削除済み）')).toBeInTheDocument();
    expect(screen.getByText(/締め日は/).textContent).toBe('締め日は\n毎月25日');
  });

  it('根拠が0件の応答・根拠を探している応答', () => {
    renderView({
      messages: [
        {
          key: 'm2',
          role: 'assistant',
          content: 'わかりません',
          model: 'm',
          note: null,
          waiting: false,
          sources: { kind: 'none', message: '参考にした文書はありません' },
        },
        {
          key: 'live',
          role: 'assistant',
          content: '',
          model: 'm',
          note: null,
          waiting: true,
          sources: { kind: 'searching', message: '文書を探しています…' },
        },
      ],
    });

    expect(screen.getByText('参考にした文書はありません')).toBeInTheDocument();
    // 根拠を探している間は「応答を待っています…」の代わりに「文書を探しています…」
    expect(screen.getByRole('status')).toHaveTextContent('文書を探しています…');
    expect(screen.queryByText('応答を待っています…')).not.toBeInTheDocument();
  });
});
