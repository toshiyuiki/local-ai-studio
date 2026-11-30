import { describe, expect, it } from 'vitest';
import {
  changedKnowledgeBaseFields,
  toKnowledgeBaseDraft,
} from '../../../../src/pages/admin/knowledge-bases/knowledgeBaseForm';
import { KNOWLEDGE_BASE } from '../../../helpers/adminFixtures';

describe('knowledgeBaseForm', () => {
  it('サーバーの値から入力の初期値を作る', () => {
    expect(toKnowledgeBaseDraft(KNOWLEDGE_BASE)).toEqual({
      name: '社内規程',
      description: '就業規則・経費精算のルール',
    });
  });

  it('変えた項目だけを取り出す（変えていなければ空）', () => {
    const draft = toKnowledgeBaseDraft(KNOWLEDGE_BASE);
    expect(changedKnowledgeBaseFields(KNOWLEDGE_BASE, draft)).toEqual({});
    expect(changedKnowledgeBaseFields(KNOWLEDGE_BASE, { ...draft, name: '新しい名前' })).toEqual({
      name: '新しい名前',
    });
    expect(changedKnowledgeBaseFields(KNOWLEDGE_BASE, { ...draft, description: '' })).toEqual({
      description: '',
    });
  });
});
