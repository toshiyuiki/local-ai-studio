import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  createDocument,
  createKnowledgeBase,
  deleteDocument,
  fetchDocuments,
  fetchKnowledgeBase,
  fetchKnowledgeBases,
  fetchProjectKnowledgeBases,
  retryDocument,
  updateKnowledgeBase,
  updateProjectKnowledgeBases,
} from '../../../src/services/admin/knowledgeBasesApi';
import {
  DOCUMENT_READY,
  KNOWLEDGE_BASE,
  knowledgeDocument,
  projectKnowledgeBase,
} from '../../helpers/adminFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

/** 送った本文（JSON）を読む */
function sentBody(fetchMock: ReturnType<typeof stubApi>, key: string): unknown {
  const [[, init]] = callsTo(fetchMock, key);
  expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  return JSON.parse(String(init?.body));
}

describe('admin/knowledgeBasesApi', () => {
  it('ナレッジの一覧・情報・文書の一覧・割り当てを GET で取得する', async () => {
    stubApi({
      'GET /api/admin/knowledge-bases': () => Response.json([KNOWLEDGE_BASE]),
      'GET /api/admin/knowledge-bases/1': () => Response.json(KNOWLEDGE_BASE),
      'GET /api/admin/knowledge-bases/1/documents': () => Response.json([DOCUMENT_READY]),
      'GET /api/admin/projects/3/knowledge-bases': () =>
        Response.json([projectKnowledgeBase(KNOWLEDGE_BASE)]),
    });

    await expect(fetchKnowledgeBases()).resolves.toEqual([KNOWLEDGE_BASE]);
    await expect(fetchKnowledgeBase(1)).resolves.toEqual(KNOWLEDGE_BASE);
    await expect(fetchDocuments(1)).resolves.toEqual([DOCUMENT_READY]);
    await expect(fetchProjectKnowledgeBases(3)).resolves.toEqual([
      projectKnowledgeBase(KNOWLEDGE_BASE),
    ]);
  });

  it('fetchKnowledgeBase は、ナレッジがないとき 404 の ApiError', async () => {
    stubApi({});
    await expect(fetchKnowledgeBase(9)).rejects.toBeInstanceOf(ApiError);
    await expect(fetchKnowledgeBase(9)).rejects.toMatchObject({ status: 404 });
  });

  it('createKnowledgeBase は POST、updateKnowledgeBase は PATCH で、本文を JSON で送る', async () => {
    const fetchMock = stubApi({
      'POST /api/admin/knowledge-bases': () => Response.json(KNOWLEDGE_BASE, { status: 201 }),
      'PATCH /api/admin/knowledge-bases/1': () => Response.json(KNOWLEDGE_BASE),
    });

    await createKnowledgeBase({ name: '社内規程', description: '' });
    await updateKnowledgeBase(1, { is_archived: true });

    expect(sentBody(fetchMock, 'POST /api/admin/knowledge-bases')).toEqual({
      name: '社内規程',
      description: '',
    });
    expect(sentBody(fetchMock, 'PATCH /api/admin/knowledge-bases/1')).toEqual({
      is_archived: true,
    });
  });

  it('createDocument は名前と本文を POST し、409 は ApiError（detail つき）', async () => {
    const pending = knowledgeDocument({ status: 'pending', chunk_count: 0 });
    const fetchMock = stubApi({
      'POST /api/admin/knowledge-bases/1/documents': () => Response.json(pending, { status: 201 }),
      'POST /api/admin/knowledge-bases/2/documents': () =>
        Response.json({ detail: '同じ名前の文書がすでにあります' }, { status: 409 }),
    });

    await expect(createDocument(1, { name: 'a.md', content: '# a' })).resolves.toEqual(pending);
    expect(sentBody(fetchMock, 'POST /api/admin/knowledge-bases/1/documents')).toEqual({
      name: 'a.md',
      content: '# a',
    });
    await expect(createDocument(2, { name: 'a.md', content: '# a' })).rejects.toMatchObject({
      status: 409,
      detail: '同じ名前の文書がすでにあります',
    });
  });

  it('deleteDocument は DELETE、retryDocument は本文 {} で POST する', async () => {
    const fetchMock = stubApi({
      'DELETE /api/admin/knowledge-bases/1/documents/5': () => noContent(),
      'POST /api/admin/knowledge-bases/1/documents/5/retry': () =>
        Response.json(knowledgeDocument({ status: 'pending' })),
    });

    await expect(deleteDocument(1, 5)).resolves.toBeUndefined();
    await expect(retryDocument(1, 5)).resolves.toMatchObject({ status: 'pending' });
    expect(callsTo(fetchMock, 'DELETE /api/admin/knowledge-bases/1/documents/5')).toHaveLength(1);
    expect(sentBody(fetchMock, 'POST /api/admin/knowledge-bases/1/documents/5/retry')).toEqual({});
  });

  it('updateProjectKnowledgeBases は、ID の一覧を knowledge_base_ids で PUT する', async () => {
    const fetchMock = stubApi({
      'PUT /api/admin/projects/3/knowledge-bases': () =>
        Response.json([projectKnowledgeBase(KNOWLEDGE_BASE)]),
    });

    await expect(updateProjectKnowledgeBases(3, [1])).resolves.toEqual([
      projectKnowledgeBase(KNOWLEDGE_BASE),
    ]);
    expect(sentBody(fetchMock, 'PUT /api/admin/projects/3/knowledge-bases')).toEqual({
      knowledge_base_ids: [1],
    });
  });
});
