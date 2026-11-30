import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthProject } from '../src/services/auth/types';
import type { Conversation } from '../src/services/chat/types';
import { chatMessage, controllableByteStream, conversation } from './helpers/chatStream';
import { conversationHistory, findConversationHistory } from './helpers/layout';
import {
  MEMBER_ME,
  PROJECT_A,
  PROJECT_B,
  USER_ME,
  projectResponse,
  renderApp,
  stubApi,
} from './helpers/mockApi';

// 画面全体のテスト：チャットの主要な流れ（12_screen_chat.md の「5.」）

const MODELS = ['gemma3:270m', 'qwen2.5:0.5b'];

/** チャットが有効で、LLM を許可しているプロジェクト */
function chatProject(project: AuthProject) {
  return { ...projectResponse(project), llm_models: MODELS };
}

describe('チャットの画面', () => {
  it('新しい会話で送ると、アドレスが変わっても画面を作り直さず、応答が少しずつ表示される', async () => {
    const stream = controllableByteStream();
    let conversations: Conversation[] = [];
    const userMessage = chatMessage(1, 'user', 'こんにちは', { model: 'gemma3:270m' });
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(chatProject(PROJECT_A)),
      'GET /api/projects/1/conversations': () => Response.json(conversations),
      'POST /api/projects/1/conversations': () => {
        conversations = [conversation(10)];
        return Response.json(conversation(10), { status: 201 });
      },
      'GET /api/projects/1/conversations/10': () =>
        Response.json({ ...conversation(10), messages: [] }),
      'POST /api/projects/1/conversations/10/messages': () =>
        new Response(stream.stream, { headers: { 'Content-Type': 'application/x-ndjson' } }),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/chat');

    expect(await screen.findByText('メッセージを入力して会話を始めましょう')).toBeInTheDocument();
    const historyList = conversationHistory();
    expect(await within(historyList).findByText('会話はまだありません')).toBeInTheDocument();

    const textarea = screen.getByLabelText('メッセージ');
    await user.type(textarea, 'こんにちは');
    await user.keyboard('{Control>}{Enter}{/Control}');

    // 会話を作り、アドレスを置き換える（右のカラムの会話に印が付く）。入力欄は同じ部品のまま
    const link = await within(historyList).findByRole('link', { name: '新しい会話' });
    expect(link).toHaveAttribute('href', '/projects/1/chat/10');
    await waitFor(() => expect(link).toHaveAttribute('aria-current', 'page'));
    expect(screen.getByLabelText('メッセージ')).toBe(textarea);
    expect(textarea).toHaveValue('');
    expect(screen.getByRole('button', { name: '停止' })).toBeInTheDocument();

    stream.pushLine({
      type: 'start',
      conversation: conversation(10, 'こんにちは'),
      user_message: userMessage,
    });
    expect(await screen.findByText('応答を待っています…')).toBeInTheDocument();

    stream.pushLine({ type: 'delta', content: 'やあ' });
    expect(await screen.findByText('やあ')).toBeInTheDocument();
    stream.pushLine({ type: 'delta', content: '、元気？' });
    expect(await screen.findByText('やあ、元気？')).toBeInTheDocument();

    conversations = [conversation(10, 'こんにちは')];
    stream.pushLine({
      type: 'done',
      assistant_message: chatMessage(2, 'assistant', 'やあ、元気？', { model: 'gemma3:270m' }),
    });
    stream.close();

    // done で会話の一覧を取り直す（タイトルが付く）
    expect(
      await within(historyList).findByRole('link', { name: 'こんにちは' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '送信' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '名前を変更' })).toBeEnabled();
  });

  it('会話の一覧から会話を選ぶと、その会話を表示する（タイトルの変更・削除）', async () => {
    let title = 'Docker の使い方';
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(chatProject(PROJECT_A)),
      'GET /api/projects/1/conversations': () =>
        Response.json(title ? [conversation(10, title), conversation(9, '別の会話')] : []),
      'GET /api/projects/1/conversations/10': () =>
        Response.json({
          ...conversation(10, title),
          messages: [
            chatMessage(1, 'user', '質問'),
            chatMessage(2, 'assistant', '答え', { status: 'interrupted' }),
          ],
        }),
      'PATCH /api/projects/1/conversations/10': (init) => {
        title = (JSON.parse(String(init?.body)) as { title: string }).title;
        return Response.json(conversation(10, title));
      },
      'DELETE /api/projects/1/conversations/10': () => {
        title = '';
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();

    renderApp('/projects/1/chat');
    const historyList = await findConversationHistory();
    await user.click(await within(historyList).findByRole('link', { name: 'Docker の使い方' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Docker の使い方' }),
    ).toBeInTheDocument();
    expect(screen.getByText('（停止しました）')).toBeInTheDocument();

    // タイトルの変更
    await user.click(screen.getByRole('button', { name: '名前を変更' }));
    const dialog = screen.getByRole('dialog', { name: '名前を変更' });
    await user.clear(within(dialog).getByLabelText('タイトル'));
    await user.type(within(dialog).getByLabelText('タイトル'), '新しい名前');
    await user.click(within(dialog).getByRole('button', { name: '保存する' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: '新しい名前' }),
    ).toBeInTheDocument();
    expect(within(historyList).getByRole('link', { name: '新しい名前' })).toBeInTheDocument();

    // 削除
    await user.click(screen.getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    expect(await screen.findByText('メッセージを入力して会話を始めましょう')).toBeInTheDocument();
    expect(await within(historyList).findByText('会話はまだありません')).toBeInTheDocument();
  });

  it('ヘッダーでプロジェクトを切り替えると、/projects/1/chat/10 から /projects/2/chat へ移る', async () => {
    const projectB = { ...PROJECT_B, features: { ...PROJECT_B.features, chat: true } };
    stubApi({
      'GET /api/auth/me': () => Response.json({ ...USER_ME, projects: [PROJECT_A, projectB] }),
      'GET /api/projects/1': () => Response.json(chatProject(PROJECT_A)),
      'GET /api/projects/2': () => Response.json(chatProject(projectB)),
      'GET /api/projects/1/conversations': () => Response.json([conversation(10, 'Aの会話')]),
      'GET /api/projects/2/conversations': () => Response.json([conversation(20, 'Bの会話')]),
      'GET /api/projects/1/conversations/10': () =>
        Response.json({ ...conversation(10, 'Aの会話'), messages: [] }),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/chat/10');
    expect(await screen.findByRole('heading', { level: 1, name: 'Aの会話' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Aプロジェクト' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bプロジェクト' }));

    // 新しい会話（B の会話の一覧が出る）
    expect(await screen.findByText('メッセージを入力して会話を始めましょう')).toBeInTheDocument();
    const historyList = conversationHistory();
    expect(await within(historyList).findByRole('link', { name: 'Bの会話' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('チャットが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」で、会話の一覧を出さない', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/2': () => Response.json(projectResponse(PROJECT_B)),
    });

    renderApp('/projects/2/chat');

    expect(await screen.findByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: '会話の履歴' })).not.toBeInTheDocument();
  });

  it('チャットの画面のときだけ、右のカラム（会話の履歴）を出す', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(chatProject(PROJECT_A)),
    });

    renderApp('/projects/1/images');

    expect(await screen.findByRole('heading', { level: 1, name: '画像生成' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: '会話の履歴' })).not.toBeInTheDocument();
  });

  it('使える LLM がないときは、入力欄の代わりにその旨を出す', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)),
      'GET /api/projects/1/conversations': () => Response.json([]),
    });

    renderApp('/projects/1/chat');

    expect(
      await screen.findByText(
        'このプロジェクトで使える LLM がありません。管理者に設定を依頼してください',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('メッセージ')).not.toBeInTheDocument();
  });
});
