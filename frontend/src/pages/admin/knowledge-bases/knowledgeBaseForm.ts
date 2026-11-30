import type { AdminKnowledgeBase, KnowledgeBaseUpdateRequest } from '../../../services/admin/types';

// ナレッジの追加・詳細の画面で使う Model（入力と、変えた項目の取り出し。13_screen_rag.md の「2.」）

/** 入力欄の名前（エラーを出すもの） */
export type KnowledgeBaseFormField = 'name' | 'description';

/** 基本の情報の入力 */
export type KnowledgeBaseDraft = {
  name: string;
  description: string;
};

/** サーバーの値から、入力の初期値を作る */
export function toKnowledgeBaseDraft(knowledgeBase: AdminKnowledgeBase): KnowledgeBaseDraft {
  return { name: knowledgeBase.name, description: knowledgeBase.description };
}

/** 変えた項目だけを、PATCH で送る形にする（変えた項目がなければ空のオブジェクト） */
export function changedKnowledgeBaseFields(
  knowledgeBase: AdminKnowledgeBase,
  draft: KnowledgeBaseDraft,
): KnowledgeBaseUpdateRequest {
  const body: KnowledgeBaseUpdateRequest = {};
  if (draft.name !== knowledgeBase.name) body.name = draft.name;
  if (draft.description !== knowledgeBase.description) body.description = draft.description;
  return body;
}

/** アーカイブする確認の文言 */
export const KNOWLEDGE_BASE_ARCHIVE_CONFIRM_MESSAGE =
  'このナレッジは RAG チャットで使えなくなります。文書は残り、解除すれば元に戻ります';
