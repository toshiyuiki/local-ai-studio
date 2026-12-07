import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  AdminKnowledgeBase,
  KnowledgeDocument,
  ProjectKnowledgeBase,
} from '../src/services/admin/types';
import {
  ADMIN_PROJECT,
  ARCHIVED_KNOWLEDGE_BASE,
  KNOWLEDGE_BASE,
  projectKnowledgeBase,
} from './helpers/adminFixtures';
import { ADMIN_ME, callsTo, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：ナレッジの管理の主要な流れ（13_screen_rag.md の「2.」）

const NOW = '2026-11-19T10:00:00+09:00';

describe('ナレッジの管理', () => {
  it('管理のメニューから一覧を開き、ナレッジを作って詳細へ移り、文書を登録する', async () => {
    const knowledgeBases: AdminKnowledgeBase[] = [];
    const documents: KnowledgeDocument[] = [];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/knowledge-bases': () => Response.json(knowledgeBases),
      'POST /api/admin/knowledge-bases': (init) => {
        const body = JSON.parse(String(init?.body)) as { name: string; description: string };
        const created: AdminKnowledgeBase = {
          ...body,
          id: 7,
          is_archived: false,
          document_count: 0,
          project_count: 0,
          created_at: NOW,
          updated_at: NOW,
        };
        knowledgeBases.push(created);
        return Response.json(created, { status: 201 });
      },
      'GET /api/admin/knowledge-bases/7': () =>
        Response.json({ ...knowledgeBases[0], document_count: documents.length }),
      'GET /api/admin/knowledge-bases/7/documents': () => Response.json(documents),
      'POST /api/admin/knowledge-bases/7/documents': (init) => {
        const body = JSON.parse(String(init?.body)) as { name: string; content: string };
        const created: KnowledgeDocument = {
          id: documents.length + 1,
          name: body.name,
          char_count: [...body.content].length,
          chunk_count: 0,
          // 待機中のままだと 3 秒ごとに取り直すので、テストでは完了として返す
          status: 'ready',
          error_message: null,
          created_at: NOW,
          updated_at: NOW,
        };
        documents.push(created);
        return Response.json(created, { status: 201 });
      },
    });
    // ブラウザでは「すべてのファイル」に切り替えれば、accept 以外のファイルも選べる
    const user = userEvent.setup({ applyAccept: false });

    renderApp('/admin');
    await user.click(await screen.findByRole('link', { name: 'ナレッジ' }));
    expect(await screen.findByText('ナレッジがありません')).toBeInTheDocument();

    // 作成する
    await user.click(screen.getByRole('button', { name: 'ナレッジを追加' }));
    const dialog = screen.getByRole('dialog', { name: 'ナレッジを追加' });
    await user.type(within(dialog).getByLabelText('名称'), '社内規程');
    await user.click(within(dialog).getByRole('button', { name: '追加する' }));

    // 詳細へ移る
    expect(
      await screen.findByRole('heading', { level: 1, name: 'ナレッジの詳細' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('名称')).toHaveValue('社内規程');
    expect(await screen.findByText('文書がありません')).toBeInTheDocument();
    const [[, createInit]] = callsTo(fetchMock, 'POST /api/admin/knowledge-bases');
    expect(JSON.parse(String(createInit?.body))).toEqual({ name: '社内規程', description: '' });

    // 文書を登録する（.pdf は送らない）
    await user.upload(screen.getByLabelText('登録するファイル'), [
      new File(['# 就業規則\n第1条'], '就業規則.md'),
      new File(['%PDF'], 'manual.pdf'),
    ]);

    const results = await screen.findByRole('list', { name: '文書の登録の結果' });
    await within(results).findByText('manual.pdf：.txt と .md のファイルだけ登録できます');
    expect(within(results).getByText('就業規則.md：登録しました')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: '文書' });
    expect(await within(table).findByText('就業規則.md')).toBeInTheDocument();
    const posts = callsTo(fetchMock, 'POST /api/admin/knowledge-bases/7/documents');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0][1]?.body))).toEqual({
      name: '就業規則.md',
      content: '# 就業規則\n第1条',
    });
  });

  it('存在しないナレッジは「ナレッジが見つかりません」', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/knowledge-bases/9': () =>
        Response.json({ detail: 'ナレッジが見つかりません' }, { status: 404 }),
    });

    renderApp('/admin/knowledge-bases/9');

    expect(await screen.findByRole('alert')).toHaveTextContent('ナレッジが見つかりません');
    expect(screen.getByRole('link', { name: 'ナレッジの一覧へ' })).toBeInTheDocument();
  });

  it('プロジェクトの詳細で、利用できるナレッジを保存する', async () => {
    let assigned: ProjectKnowledgeBase[] = [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
      'GET /api/admin/projects/1/members': () => Response.json([]),
      'GET /api/admin/llm-models': () => Response.json([]),
      'GET /api/admin/projects/1/llm-models': () => Response.json([]),
      'GET /api/admin/knowledge-bases': () =>
        Response.json([KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE]),
      'GET /api/admin/projects/1/knowledge-bases': () => Response.json(assigned),
      'PUT /api/admin/projects/1/knowledge-bases': (init) => {
        const { knowledge_base_ids } = JSON.parse(String(init?.body)) as {
          knowledge_base_ids: number[];
        };
        assigned = [KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE]
          .filter((kb) => knowledge_base_ids.includes(kb.id))
          .map(projectKnowledgeBase);
        return Response.json(assigned);
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/projects/1');
    const section = (await screen.findByRole('heading', { name: '利用できるナレッジ' })).closest(
      'section',
    )!;
    // RAG が無効なプロジェクト（ADMIN_PROJECT）なので注意を出す
    expect(
      await within(section).findByText('RAG が無効のため、メンバーはこのナレッジを使えません'),
    ).toBeInTheDocument();
    expect(
      within(section).getByRole('checkbox', { name: '古い規程（アーカイブ済み）' }),
    ).toBeChecked();
    // 区画の並び（11_screen_user_project.md の「12.」）：基本の情報 → メンバー → 利用できる… → アーカイブ
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      '基本の情報',
      'メンバー',
      '利用できる LLM',
      '利用できるナレッジ',
      '利用できる画像生成モデル',
      '利用できる LoRA',
      '利用できる画像ライブラリ',
      'アーカイブ',
    ]);

    await user.click(within(section).getByRole('checkbox', { name: '古い規程（アーカイブ済み）' }));
    await user.click(within(section).getByRole('checkbox', { name: '社内規程' }));
    await user.click(within(section).getByRole('button', { name: '保存する' }));

    expect(await within(section).findByText('保存しました')).toBeInTheDocument();
    const [[, init]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/knowledge-bases');
    expect(JSON.parse(String(init?.body))).toEqual({ knowledge_base_ids: [1] });
    expect(within(section).getByRole('checkbox', { name: '社内規程' })).toBeChecked();
    // 割り当てを外したアーカイブ済みのナレッジは、並びから消える
    expect(
      within(section).queryByRole('checkbox', { name: '古い規程（アーカイブ済み）' }),
    ).not.toBeInTheDocument();
  });
});
