import { describe, expect, it } from 'vitest';
import {
  KNOWLEDGE_BASE_UNAVAILABLE_MESSAGE,
  NO_KNOWLEDGE_BASE_MESSAGE,
  chooseKnowledgeBase,
  knowledgeBaseBlock,
  knowledgeBaseLabel,
  knowledgeBaseOptions,
  toKnowledgeBaseId,
} from '../../../src/pages/rag/ragModel';

const KBS = [
  { id: 3, name: '社内規程' },
  { id: 1, name: '製品マニュアル' },
];

describe('ragModel', () => {
  it('chooseKnowledgeBase：選んだナレッジが使えればそれ、なければ先頭、空なら null', () => {
    expect(chooseKnowledgeBase(KBS, 1)).toEqual(KBS[1]);
    expect(chooseKnowledgeBase(KBS, null)).toEqual(KBS[0]);
    expect(chooseKnowledgeBase(KBS, 99)).toEqual(KBS[0]);
    expect(chooseKnowledgeBase([], 1)).toBeNull();
  });

  it('knowledgeBaseOptions・toKnowledgeBaseId：選択肢の値は ID の文字列', () => {
    expect(knowledgeBaseOptions(KBS)).toEqual([
      { value: '3', label: '社内規程' },
      { value: '1', label: '製品マニュアル' },
    ]);
    expect(toKnowledgeBaseId('3')).toBe(3);
    expect(toKnowledgeBaseId('')).toBeNull();
    expect(toKnowledgeBaseId('abc')).toBeNull();
  });

  it('knowledgeBaseBlock：新しい会話は、使えるナレッジがなければ送れない', () => {
    expect(knowledgeBaseBlock(KBS, undefined, true)).toBeNull();
    expect(knowledgeBaseBlock([], undefined, true)).toBe(NO_KNOWLEDGE_BASE_MESSAGE);
    expect(NO_KNOWLEDGE_BASE_MESSAGE).toBe(
      'このプロジェクトで使えるナレッジがありません。管理者に設定を依頼してください',
    );
  });

  it('knowledgeBaseBlock：開いている会話は、そのナレッジがプロジェクトで使えなければ送れない', () => {
    const detail = { knowledge_base: { id: 1, name: '製品マニュアル' } };
    expect(knowledgeBaseBlock(KBS, detail, false)).toBeNull();
    expect(knowledgeBaseBlock([KBS[0]], detail, false)).toBe(KNOWLEDGE_BASE_UNAVAILABLE_MESSAGE);
    expect(KNOWLEDGE_BASE_UNAVAILABLE_MESSAGE).toBe(
      'この会話のナレッジは使えなくなりました。新しい会話を始めてください',
    );
    // 読み込み中は判断しない
    expect(knowledgeBaseBlock([], undefined, false)).toBeNull();
  });

  it('knowledgeBaseLabel：「ナレッジ：○○」', () => {
    expect(knowledgeBaseLabel({ knowledge_base: { id: 1, name: '社内規程' } })).toBe(
      'ナレッジ：社内規程',
    );
  });
});
