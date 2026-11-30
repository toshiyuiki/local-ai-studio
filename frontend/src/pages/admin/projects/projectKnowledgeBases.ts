import type { AdminKnowledgeBase, ProjectKnowledgeBase } from '../../../services/admin/types';

// プロジェクトの詳細の「利用できるナレッジ」の区画で使う Model（13_screen_rag.md の「2.」）

/** ナレッジのチェックボックス 1つ分の元になる値 */
export type KnowledgeBaseOption = {
  id: number;
  name: string;
  /** アーカイブしている（割り当てているものだけが並ぶ） */
  archived: boolean;
};

/** 名前の順に並べるための比較 */
function compareNames(a: KnowledgeBaseOption, b: KnowledgeBaseOption): number {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id - b.id;
}

/**
 * チェックボックスに並べるナレッジを作る（名前の順）。
 * アーカイブしていないナレッジと、割り当てているナレッジ（アーカイブしたものも）を並べる
 * @param all ナレッジの一覧（アーカイブしたものも含む）
 * @param assigned プロジェクトに割り当てているナレッジ
 */
export function toKnowledgeBaseOptions(
  all: readonly AdminKnowledgeBase[],
  assigned: readonly ProjectKnowledgeBase[],
): KnowledgeBaseOption[] {
  const options = new Map<number, KnowledgeBaseOption>();
  for (const kb of all) {
    if (!kb.is_archived) options.set(kb.id, { id: kb.id, name: kb.name, archived: false });
  }
  for (const kb of assigned) {
    if (options.has(kb.id)) continue;
    // ナレッジの一覧の値が新しければそちらを使う（名前の変更・アーカイブの解除の直後など）
    const latest = all.find((item) => item.id === kb.id);
    options.set(kb.id, {
      id: kb.id,
      name: latest?.name ?? kb.name,
      archived: latest?.is_archived ?? kb.is_archived,
    });
  }
  return [...options.values()].sort(compareNames);
}

/** チェックボックスの文言（アーカイブしたものには「（アーカイブ済み）」と添える） */
export function knowledgeBaseOptionLabel(option: KnowledgeBaseOption): string {
  return option.archived ? `${option.name}（アーカイブ済み）` : option.name;
}

/** RAG が無効なプロジェクトで出す注意 */
export const RAG_DISABLED_NOTICE = 'RAG が無効のため、メンバーはこのナレッジを使えません';

/** 「利用できるナレッジ」の区画に渡す値 */
export type ProjectKnowledgeBasesSectionProps = {
  projectId: number;
  /** プロジェクトで RAG が有効か（保存済みの値） */
  ragEnabled: boolean;
};
