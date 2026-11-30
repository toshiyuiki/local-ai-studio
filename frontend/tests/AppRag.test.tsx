import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthProject } from '../src/services/auth/types';
import type { ProjectResponse } from '../src/services/projects/types';
import type { RagConversation, RagMessage } from '../src/services/rag/types';
import { controllableByteStream } from './helpers/chatStream';
import { conversationHistory } from './helpers/layout';
import { MEMBER_ME, PROJECT_B, projectResponse, renderApp, stubApi } from './helpers/mockApi';
import { ragConversation, ragMessage, source } from './helpers/ragStream';

// 画面全体のテスト：RAG チャットの主要な流れ（13_screen_rag.md の「3.」）

const KNOWLEDGE_BASES: ProjectResponse['knowledge_bases'] = [
  { id: 3, name: '社内規程', description: '' },
  { id: 1, name: '製品マニュアル', description: '' },
];

/** RAG が有効で、LLM とナレッジを使えるプロジェクト（B） */
function ragProject(
  project: AuthProject,
  knowledgeBases: ProjectResponse['knowledge_bases'] = KNOWLEDGE_BASES,
): ProjectResponse {
  return {
    ...projectResponse(project),
    llm_models: ['gemma3:270m'],
    knowledge_bases: knowledgeBases,
  };
}

describe('RAG チャットの画面', () => {
  it('ナレッジを選んで送ると、会話を作ってアドレスを置き換え、根拠と応答を表示する', async () => {
    const stream = controllableByteStream();
    let conversations: RagConversation[] = [];
    const created = ragConversation(20, null, { id: 1, name: '製品マニュアル' });
    let createdBody: unknown = null;
    let savedMessages: RagMessage[] = [];
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/2': () => Response.json(ragProject(PROJECT_B)),
      'GET /api/projects/2/rag/conversations': () => Response.json(conversations),
      'POST /api/projects/2/rag/conversations': (init) => {
        createdBody = JSON.parse(String(init?.body));
        conversations = [created];
        return Response.json(created, { status: 201 });
      },
      'GET /api/projects/2/rag/conversations/20': () =>
        Response.json({ ...created, messages: savedMessages }),
      'POST /api/projects/2/rag/conversations/20/messages': () =>
        new Response(stream.stream, { headers: { 'Content-Type': 'application/x-ndjson' } }),
    });
    const user = userEvent.setup();

    renderApp('/projects/2/rag');

    expect(await screen.findByRole('heading', { level: 1, name: 'RAG' })).toBeInTheDocument();
    const historyList = conversationHistory();
    expect(await within(historyList).findByText('会話はまだありません')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('ナレッジ'), '製品マニュアル');
    await user.type(screen.getByLabelText('メッセージ'), '使い方は？');
    await user.click(screen.getByRole('button', { name: '送信' }));

    // 会話を作り、アドレスを置き換える（右のカラムの会話の名前の下にナレッジの名前）
    const link = await within(historyList).findByRole('link', {
      name: '新しい会話 製品マニュアル',
    });
    expect(link).toHaveAttribute('href', '/projects/2/rag/20');
    await waitFor(() => expect(link).toHaveAttribute('aria-current', 'page'));
    expect(createdBody).toEqual({ knowledge_base_id: 1 });
    // 会話を開いたので、ナレッジの選択欄の代わりに「ナレッジ：○○」
    expect(await screen.findByText('ナレッジ：製品マニュアル')).toBeInTheDocument();
    expect(screen.queryByLabelText('ナレッジ')).not.toBeInTheDocument();

    stream.pushLine({
      type: 'start',
      conversation: { ...created, title: '使い方は？' },
      user_message: ragMessage(1, 'user', '使い方は？'),
    });
    expect(await screen.findByText('文書を探しています…')).toBeInTheDocument();

    stream.pushLine({
      type: 'sources',
      sources: [source(1, { document_name: 'マニュアル.md', content: '電源を入れる' })],
    });
    expect(await screen.findByText('参考にした文書（1件）')).toBeInTheDocument();
    expect(screen.getByText('応答を待っています…')).toBeInTheDocument();

    stream.pushLine({ type: 'delta', content: '電源を入れます' });
    expect(await screen.findByText('電源を入れます')).toBeInTheDocument();

    conversations = [{ ...created, title: '使い方は？' }];
    savedMessages = [
      ragMessage(1, 'user', '使い方は？'),
      ragMessage(2, 'assistant', '電源を入れます', {
        sources: [source(1, { document_name: 'マニュアル.md', content: '電源を入れる' })],
      }),
    ];
    stream.pushLine({
      type: 'done',
      assistant_message: ragMessage(2, 'assistant', '電源を入れます', {
        sources: [source(1, { document_name: 'マニュアル.md', content: '電源を入れる' })],
      }),
    });
    stream.close();

    expect(
      await within(historyList).findByRole('link', { name: '使い方は？ 製品マニュアル' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '送信' })).toBeInTheDocument();
    await user.click(screen.getByText('参考にした文書（1件）'));
    expect(screen.getByText('[1] マニュアル.md')).toBeVisible();
  });

  it('送信の 400（ナレッジが使えない）で、プロジェクトを取り直し、「使えなくなりました」の表示に変わる', async () => {
    let knowledgeBases = KNOWLEDGE_BASES;
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/2': () => Response.json(ragProject(PROJECT_B, knowledgeBases)),
      'GET /api/projects/2/rag/conversations': () => Response.json([ragConversation(20, '締め日')]),
      'GET /api/projects/2/rag/conversations/20': () =>
        Response.json({ ...ragConversation(20, '締め日'), messages: [] }),
      'POST /api/projects/2/rag/conversations/20/messages': () => {
        knowledgeBases = [];
        return Response.json(
          { detail: 'このナレッジはこのプロジェクトでは使えません' },
          { status: 400 },
        );
      },
    });
    const user = userEvent.setup();

    renderApp('/projects/2/rag/20');

    expect(await screen.findByText('ナレッジ：社内規程')).toBeInTheDocument();
    await user.type(screen.getByLabelText('メッセージ'), '締め日は？');
    await user.click(screen.getByRole('button', { name: '送信' }));

    expect(
      await screen.findByText('この会話のナレッジは使えなくなりました。新しい会話を始めてください'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('メッセージ')).not.toBeInTheDocument();
  });

  it('RAG が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」で、会話の一覧を出さない', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () =>
        Response.json({ ...projectResponse(MEMBER_ME.projects[0]), llm_models: ['m'] }),
    });

    renderApp('/projects/1/rag');

    expect(await screen.findByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: '会話の履歴' })).not.toBeInTheDocument();
  });
});
