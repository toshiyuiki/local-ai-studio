import { describe, expect, it } from 'vitest';
import {
  knowledgeBaseOptionLabel,
  toKnowledgeBaseOptions,
} from '../../../../src/pages/admin/projects/projectKnowledgeBases';
import {
  ARCHIVED_KNOWLEDGE_BASE,
  KNOWLEDGE_BASE,
  projectKnowledgeBase,
} from '../../../helpers/adminFixtures';

const OTHER = { ...KNOWLEDGE_BASE, id: 3, name: 'あいさつ集' };

describe('projectKnowledgeBases', () => {
  it('アーカイブしていないナレッジを名前の順に並べる（アーカイブしたものは出さない）', () => {
    expect(toKnowledgeBaseOptions([KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE, OTHER], [])).toEqual([
      { id: 3, name: 'あいさつ集', archived: false },
      { id: 1, name: '社内規程', archived: false },
    ]);
  });

  it('割り当てているアーカイブしたナレッジも並べる', () => {
    expect(
      toKnowledgeBaseOptions(
        [KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE],
        [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)],
      ),
    ).toEqual([
      { id: 2, name: '古い規程', archived: true },
      { id: 1, name: '社内規程', archived: false },
    ]);
  });

  it('割り当てているが、ナレッジの一覧にない（取得できていない）ものは、割り当ての値で並べる', () => {
    expect(toKnowledgeBaseOptions([], [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)])).toEqual([
      { id: 2, name: '古い規程', archived: true },
    ]);
  });

  it('ナレッジがなければ空', () => {
    expect(toKnowledgeBaseOptions([], [])).toEqual([]);
  });

  it('アーカイブしたものには「（アーカイブ済み）」と添える', () => {
    expect(knowledgeBaseOptionLabel({ id: 1, name: '社内規程', archived: false })).toBe('社内規程');
    expect(knowledgeBaseOptionLabel({ id: 2, name: '古い規程', archived: true })).toBe(
      '古い規程（アーカイブ済み）',
    );
  });
});
