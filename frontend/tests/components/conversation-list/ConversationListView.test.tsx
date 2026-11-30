import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ConversationListView, {
  type ConversationListViewProps,
} from '../../../src/components/conversation-list/ConversationListView';

function renderView(
  overrides: Partial<ConversationListViewProps> = {},
  path = '/projects/1/chat/10',
) {
  const props: ConversationListViewProps = {
    newConversationPath: '/projects/1/chat',
    status: null,
    groups: [
      {
        label: '今日',
        items: [{ id: 10, to: '/projects/1/chat/10', label: 'Docker の使い方', time: '14:02' }],
      },
      {
        label: '昨日',
        items: [{ id: 9, to: '/projects/1/chat/9', label: '新しい会話', time: '11/26 17:15' }],
      },
    ],
    onReload: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <ConversationListView {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('ConversationListView', () => {
  it('「新しい会話」と会話の一覧を出し、開いている会話に印を付ける', () => {
    renderView();

    const region = screen.getByRole('region', { name: '会話の一覧' });
    expect(within(region).getByRole('link', { name: '新しい会話を始める' })).toHaveAttribute(
      'href',
      '/projects/1/chat',
    );
    const items = within(region).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Docker の使い方 14:02',
      '新しい会話 11/26 17:15',
    ]);
    expect(within(region).getByRole('link', { name: 'Docker の使い方' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(items[1]).getByRole('link')).not.toHaveAttribute('aria-current');
  });

  it('「新しい会話」と一覧の間に、見出し「会話の履歴」を出す（17_screen_layout.md の「4.」）', () => {
    renderView();

    const region = screen.getByRole('region', { name: '会話の一覧' });
    const heading = within(region).getByRole('heading', { level: 2, name: '会話の履歴' });
    const newLink = within(region).getByRole('link', { name: '新しい会話を始める' });
    // 「新しい会話」は主ボタンの見た目（17_screen_layout.md の「11.」）
    expect(newLink).toHaveClass('button', 'button--primary');
    const list = within(region).getAllByRole('list')[0];
    expect(
      newLink.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(heading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('会話がないときは「会話はまだありません」', () => {
    renderView({ groups: [] });

    expect(screen.getByText('会話はまだありません')).toBeInTheDocument();
    // 見出しは、空・取得中・エラーのときも出す
    expect(screen.getByRole('heading', { level: 2, name: '会話の履歴' })).toBeInTheDocument();
  });

  it('取得中・エラーの表示', async () => {
    const user = userEvent.setup();
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');

    const props = renderView({
      status: { kind: 'error', message: '会話を読み込めませんでした（500）' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('会話を読み込めませんでした（500）');
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('日付のまとまりごとに見出し（h3）とリストを分け、日時は読み上げない', () => {
    renderView();

    const region = screen.getByRole('region', { name: '会話の一覧' });
    expect(
      within(region)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['今日', '昨日']);
    const lists = within(region).getAllByRole('list');
    expect(lists).toHaveLength(2);
    expect(within(lists[1]).getByRole('link', { name: '新しい会話' })).toHaveAttribute(
      'href',
      '/projects/1/chat/9',
    );
    // 日時は見た目だけ（リンクの読み上げ名は会話の名前だけ）
    const time = within(lists[0]).getByText('14:02');
    expect(time).toHaveAttribute('aria-hidden', 'true');
    expect(within(region).getByRole('link', { name: 'Docker の使い方' })).toBeInTheDocument();
  });

  it('RAG の会話は、名前の下にナレッジの名前を出す', () => {
    renderView(
      {
        newConversationPath: '/projects/1/rag',
        groups: [
          {
            label: '今日',
            items: [
              {
                id: 20,
                to: '/projects/1/rag/20',
                label: '締め日',
                description: '社内規程',
                time: '14:02',
              },
            ],
          },
        ],
      },
      '/projects/1/rag/20',
    );

    const link = screen.getByRole('link', { name: '締め日 社内規程' });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(within(link).getByText('社内規程')).toHaveClass('conversation-list__description');
    // ナレッジの名前と日時を同じ行に並べる
    expect(within(link).getByText('・ 14:02', { exact: false })).toHaveClass(
      'conversation-list__time',
    );
  });
});
