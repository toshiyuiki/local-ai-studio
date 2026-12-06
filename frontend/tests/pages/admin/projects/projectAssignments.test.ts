import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_TEXTS,
  assignmentOptionLabel,
  toAssignmentOptions,
} from '../../../../src/pages/admin/projects/projectAssignments';
import {
  ARCHIVED_IMAGE_LIBRARY,
  ARCHIVED_KNOWLEDGE_BASE,
  IMAGE_LIBRARY,
  KNOWLEDGE_BASE,
  projectImageLibrary,
  projectKnowledgeBase,
} from '../../../helpers/adminFixtures';

const OTHER = { ...KNOWLEDGE_BASE, id: 3, name: 'あいさつ集' };

describe('projectAssignments', () => {
  it('アーカイブしていないものを名前の順に並べる（アーカイブしたものは出さない）', () => {
    expect(toAssignmentOptions([KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE, OTHER], [])).toEqual([
      { id: 3, name: 'あいさつ集', archived: false },
      { id: 1, name: '社内規程', archived: false },
    ]);
  });

  it('割り当てているアーカイブしたものも並べる', () => {
    expect(
      toAssignmentOptions(
        [KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE],
        [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)],
      ),
    ).toEqual([
      { id: 2, name: '古い規程', archived: true },
      { id: 1, name: '社内規程', archived: false },
    ]);
  });

  it('画像ライブラリでも、アーカイブしていないものと割り当てているものを名前の順に並べる', () => {
    const other = { ...IMAGE_LIBRARY, id: 3, name: 'あいう資料' };
    expect(
      toAssignmentOptions(
        [IMAGE_LIBRARY, ARCHIVED_IMAGE_LIBRARY, other],
        [projectImageLibrary(ARCHIVED_IMAGE_LIBRARY)],
      ),
    ).toEqual([
      { id: 3, name: 'あいう資料', archived: false },
      { id: 1, name: 'キャラクター資料', archived: false },
      { id: 2, name: '古い資料', archived: true },
    ]);
  });

  it('割り当てていないアーカイブ済みのものは並べない', () => {
    expect(toAssignmentOptions([ARCHIVED_IMAGE_LIBRARY], [])).toEqual([]);
  });

  it('割り当てているが、一覧にない（取得できていない）ものは、割り当ての値で並べる', () => {
    expect(toAssignmentOptions([], [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)])).toEqual([
      { id: 2, name: '古い規程', archived: true },
    ]);
  });

  it('割り当てているアーカイブしたものは、一覧の値が新しければそちらを使う（名前の変更の直後など）', () => {
    const renamed = { ...ARCHIVED_KNOWLEDGE_BASE, name: '古い規程（旧）' };
    expect(toAssignmentOptions([renamed], [projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE)])).toEqual(
      [{ id: 2, name: '古い規程（旧）', archived: true }],
    );
  });

  it('並べるものがなければ空', () => {
    expect(toAssignmentOptions([], [])).toEqual([]);
  });

  it('アーカイブしたものには「（アーカイブ済み）」と添える', () => {
    expect(assignmentOptionLabel({ id: 1, name: '社内規程', archived: false })).toBe('社内規程');
    expect(assignmentOptionLabel({ id: 2, name: '古い規程', archived: true })).toBe(
      '古い規程（アーカイブ済み）',
    );
  });

  it('機能が無効なときの注意', () => {
    expect(ASSIGNMENT_TEXTS.knowledgeBases.featureDisabledNotice).toBe(
      'RAG が無効のため、メンバーはこのナレッジを使えません',
    );
    expect(ASSIGNMENT_TEXTS.imageLibraries.featureDisabledNotice).toBe(
      '画像検索が無効のため、メンバーはこの画像ライブラリを使えません',
    );
  });
});
