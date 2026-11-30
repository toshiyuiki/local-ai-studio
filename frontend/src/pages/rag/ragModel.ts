import type { ProjectResponse } from '../../services/projects/types';
import type { RagConversationDetail } from '../../services/rag/types';

// RAG チャットの画面だけで使う Model（ナレッジの選択・表示、送れないときの文言）。13_screen_rag.md の「3.」

/** プロジェクトで使えるナレッジ（GET /api/projects/{id} の knowledge_bases の1件） */
export type UsableKnowledgeBase = Pick<ProjectResponse['knowledge_bases'][number], 'id' | 'name'>;

/** 使えるナレッジがないときの文言（新しい会話） */
export const NO_KNOWLEDGE_BASE_MESSAGE =
  'このプロジェクトで使えるナレッジがありません。管理者に設定を依頼してください';

/** 開いている会話のナレッジが使えなくなったときの文言 */
export const KNOWLEDGE_BASE_UNAVAILABLE_MESSAGE =
  'この会話のナレッジは使えなくなりました。新しい会話を始めてください';

/**
 * 新しい会話で使うナレッジ。
 * 選んだナレッジが、今も使えるナレッジの中にあればそれ。なければ先頭（名前の順は API が決める）。
 * 使えるナレッジがなければ null
 */
export function chooseKnowledgeBase(
  knowledgeBases: readonly UsableKnowledgeBase[],
  choice: number | null,
): UsableKnowledgeBase | null {
  return knowledgeBases.find((kb) => kb.id === choice) ?? knowledgeBases[0] ?? null;
}

/** ナレッジの選択欄の選択肢（値は ID の文字列） */
export function knowledgeBaseOptions(
  knowledgeBases: readonly UsableKnowledgeBase[],
): { value: string; label: string }[] {
  return knowledgeBases.map((kb) => ({ value: String(kb.id), label: kb.name }));
}

/** 選択欄の値（ID の文字列）を ID にする（数字でなければ null） */
export function toKnowledgeBaseId(value: string): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * 送れないときに、入力欄の場所に出す文言（送れるなら null）
 * @param detail 開いている会話の内容（新しい会話・読み込み中は undefined）
 * @param isNew 新しい会話の画面か
 */
export function knowledgeBaseBlock(
  knowledgeBases: readonly UsableKnowledgeBase[],
  detail: Pick<RagConversationDetail, 'knowledge_base'> | undefined,
  isNew: boolean,
): string | null {
  if (isNew) return knowledgeBases.length === 0 ? NO_KNOWLEDGE_BASE_MESSAGE : null;
  if (!detail) return null;
  // 割り当てを外した・アーカイブしたナレッジは、プロジェクトの knowledge_bases に入らない
  return knowledgeBases.some((kb) => kb.id === detail.knowledge_base.id)
    ? null
    : KNOWLEDGE_BASE_UNAVAILABLE_MESSAGE;
}

/** タイトルの下に出す文言（「ナレッジ：○○」） */
export function knowledgeBaseLabel(detail: Pick<RagConversationDetail, 'knowledge_base'>): string {
  return `ナレッジ：${detail.knowledge_base.name}`;
}
