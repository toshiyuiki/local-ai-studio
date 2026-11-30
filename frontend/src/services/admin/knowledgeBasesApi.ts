import { apiFetch } from '../../api/client';
import type {
  AdminKnowledgeBase,
  KnowledgeBaseCreateRequest,
  KnowledgeBaseUpdateRequest,
  KnowledgeDocument,
  KnowledgeDocumentCreateRequest,
  KnowledgeDocumentRetryRequest,
  ProjectKnowledgeBase,
  ProjectKnowledgeBasesUpdateRequest,
} from './types';

// ナレッジの管理の API（22_api_rag.md の「3.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** ナレッジの一覧（アーカイブしたものも含む。ID の順） */
export function fetchKnowledgeBases(): Promise<AdminKnowledgeBase[]> {
  return apiFetch<AdminKnowledgeBase[]>('/admin/knowledge-bases');
}

/** ナレッジを作成する（名称が使われていれば 409 の ApiError） */
export function createKnowledgeBase(body: KnowledgeBaseCreateRequest): Promise<AdminKnowledgeBase> {
  return apiFetch<AdminKnowledgeBase>('/admin/knowledge-bases', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** ナレッジの情報（存在しなければ 404 の ApiError） */
export function fetchKnowledgeBase(knowledgeBaseId: number): Promise<AdminKnowledgeBase> {
  return apiFetch<AdminKnowledgeBase>(`/admin/knowledge-bases/${knowledgeBaseId}`);
}

/** ナレッジを変更する（送った項目だけを変える。アーカイブ・解除もこれで行う） */
export function updateKnowledgeBase(
  knowledgeBaseId: number,
  body: KnowledgeBaseUpdateRequest,
): Promise<AdminKnowledgeBase> {
  return apiFetch<AdminKnowledgeBase>(`/admin/knowledge-bases/${knowledgeBaseId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** 文書の一覧（登録した順） */
export function fetchDocuments(knowledgeBaseId: number): Promise<KnowledgeDocument[]> {
  return apiFetch<KnowledgeDocument[]>(`/admin/knowledge-bases/${knowledgeBaseId}/documents`);
}

/**
 * 文書を登録する（201。埋め込みは裏で行うので、status は pending で返る）。
 * 拡張子が違えば 400、同じ名前の文書があれば 409 の ApiError
 */
export function createDocument(
  knowledgeBaseId: number,
  body: KnowledgeDocumentCreateRequest,
): Promise<KnowledgeDocument> {
  return apiFetch<KnowledgeDocument>(`/admin/knowledge-bases/${knowledgeBaseId}/documents`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 文書を削除する（204。文書がなければ 404 の ApiError） */
export async function deleteDocument(knowledgeBaseId: number, documentId: number): Promise<void> {
  await apiFetch<void>(`/admin/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`, {
    method: 'DELETE',
  });
}

/** エラーになった文書の埋め込みをやり直す（error 以外の文書なら 409 の ApiError） */
export function retryDocument(
  knowledgeBaseId: number,
  documentId: number,
): Promise<KnowledgeDocument> {
  const body: KnowledgeDocumentRetryRequest = {};
  return apiFetch<KnowledgeDocument>(
    `/admin/knowledge-bases/${knowledgeBaseId}/documents/${documentId}/retry`,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

/** プロジェクトに割り当てたナレッジ（アーカイブしたものも含む。名前の順） */
export function fetchProjectKnowledgeBases(projectId: number): Promise<ProjectKnowledgeBase[]> {
  return apiFetch<ProjectKnowledgeBase[]>(`/admin/projects/${projectId}/knowledge-bases`);
}

/**
 * プロジェクトに割り当てるナレッジを、ids でまとめて置き換える
 * （存在しないナレッジ・アーカイブしたナレッジを新しく割り当てようとしたら 400、
 *  同時のほかの設定と重なったら 409 の ApiError）
 */
export function updateProjectKnowledgeBases(
  projectId: number,
  ids: readonly number[],
): Promise<ProjectKnowledgeBase[]> {
  const body: ProjectKnowledgeBasesUpdateRequest = { knowledge_base_ids: [...ids] };
  return apiFetch<ProjectKnowledgeBase[]>(`/admin/projects/${projectId}/knowledge-bases`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
