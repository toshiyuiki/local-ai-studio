import { describe, expect, it } from 'vitest';
import {
  deleteDocumentConfirmMessage,
  hasInProgressDocuments,
  toDocumentRow,
  uploadResultText,
} from '../../../../src/pages/admin/knowledge-bases/knowledgeDocuments';
import { DOCUMENT_READY, knowledgeDocument } from '../../../helpers/adminFixtures';

describe('knowledgeDocuments', () => {
  it('待機中・処理中の文書が1つでもあれば true', () => {
    expect(hasInProgressDocuments(undefined)).toBe(false);
    expect(hasInProgressDocuments([])).toBe(false);
    expect(
      hasInProgressDocuments([DOCUMENT_READY, knowledgeDocument({ id: 6, status: 'error' })]),
    ).toBe(false);
    expect(
      hasInProgressDocuments([DOCUMENT_READY, knowledgeDocument({ id: 6, status: 'pending' })]),
    ).toBe(true);
    expect(hasInProgressDocuments([knowledgeDocument({ status: 'processing' })])).toBe(true);
  });

  it('完了の文書の行：文字数・チャンク数をカンマで区切る', () => {
    const row = toDocumentRow(DOCUMENT_READY);
    expect(row).toMatchObject({
      id: 5,
      name: '就業規則.md',
      charCount: '12,034',
      chunkCount: '38',
      status: '完了',
      errorMessage: null,
      canRetry: false,
    });
    expect(row.createdAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('完了でない文書は、チャンク数を「ー」にする。エラーのときは理由を出し、やり直せる', () => {
    expect(toDocumentRow(knowledgeDocument({ status: 'pending', chunk_count: 0 }))).toMatchObject({
      chunkCount: 'ー',
      status: '待機中',
      errorMessage: null,
      canRetry: false,
    });
    expect(
      toDocumentRow(
        knowledgeDocument({
          status: 'error',
          chunk_count: 0,
          error_message: 'Ollama に接続できません',
        }),
      ),
    ).toMatchObject({
      chunkCount: 'ー',
      status: 'エラー',
      errorMessage: 'Ollama に接続できません',
      canRetry: true,
    });
  });

  it('状態の文字の色：待機中・処理中は warning、完了は success、エラーは danger', () => {
    const tone = (status: 'pending' | 'processing' | 'ready' | 'error') =>
      toDocumentRow(knowledgeDocument({ status })).statusTone;
    expect(tone('pending')).toBe('warning');
    expect(tone('processing')).toBe('warning');
    expect(tone('ready')).toBe('success');
    expect(tone('error')).toBe('danger');
  });

  it('削除の確認の文言、登録の結果の文言', () => {
    expect(deleteDocumentConfirmMessage('就業規則.md')).toBe(
      '「就業規則.md」を削除します。過去の RAG の回答の根拠は残ります',
    );
    expect(uploadResultText('a.md', null)).toBe('a.md：登録しました');
    expect(uploadResultText('a.pdf', '.txt と .md のファイルだけ登録できます')).toBe(
      'a.pdf：.txt と .md のファイルだけ登録できます',
    );
  });
});
