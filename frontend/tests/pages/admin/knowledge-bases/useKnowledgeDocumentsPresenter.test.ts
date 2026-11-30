import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useKnowledgeDocumentsPresenter } from '../../../../src/pages/admin/knowledge-bases/useKnowledgeDocumentsPresenter';
import {
  createDocument,
  deleteDocument,
  fetchDocuments,
  retryDocument,
} from '../../../../src/services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { DOCUMENT_READY, KNOWLEDGE_BASE, knowledgeDocument } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  fetchDocuments: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  retryDocument: vi.fn(),
}));

const ERROR_DOCUMENT = knowledgeDocument({
  id: 6,
  name: '経費.txt',
  status: 'error',
  chunk_count: 0,
  error_message: 'Ollama に接続できません',
});

async function renderLoaded(client = createTestQueryClient()) {
  const { result } = renderHook(() => useKnowledgeDocumentsPresenter({ knowledgeBaseId: 1 }), {
    wrapper: createWrapper({}, client),
  });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

/** テキストのファイルを作る */
function textFile(name: string, content: BlobPart = '本文'): File {
  return new File([content], name);
}

describe('useKnowledgeDocumentsPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchDocuments).mockResolvedValue([DOCUMENT_READY, ERROR_DOCUMENT]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('文書の一覧を表の行にして渡す', async () => {
    const result = await renderLoaded();

    expect(fetchDocuments).toHaveBeenCalledWith(1);
    expect(
      result.current.viewProps.rows.map((row) => [row.name, row.status, row.canRetry]),
    ).toEqual([
      ['就業規則.md', '完了', false],
      ['経費.txt', 'エラー', true],
    ]);
  });

  describe('取り直し', () => {
    it('待機中・処理中の文書がある間は 3 秒ごとに取り直し、すべて終わったら止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchDocuments)
        .mockResolvedValueOnce([knowledgeDocument({ status: 'pending', chunk_count: 0 })])
        .mockResolvedValueOnce([knowledgeDocument({ status: 'processing', chunk_count: 0 })])
        .mockResolvedValue([DOCUMENT_READY]);
      const result = await renderLoaded();
      expect(result.current.viewProps.rows[0].status).toBe('待機中');

      await act(() => vi.advanceTimersByTimeAsync(3000));
      await waitFor(() => expect(result.current.viewProps.rows[0].status).toBe('処理中'));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      await waitFor(() => expect(result.current.viewProps.rows[0].status).toBe('完了'));
      expect(fetchDocuments).toHaveBeenCalledTimes(3);

      await act(() => vi.advanceTimersByTimeAsync(9000));
      expect(fetchDocuments).toHaveBeenCalledTimes(3);
    });

    it('すべて終わっている（完了・エラー）ときは取り直さない', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await renderLoaded();

      await act(() => vi.advanceTimersByTimeAsync(9000));

      expect(fetchDocuments).toHaveBeenCalledTimes(1);
    });
  });

  describe('文書の追加', () => {
    it('選んだファイルを1つずつ確かめて順に送り、ファイルごとの結果を選んだ順に渡す', async () => {
      const client = createTestQueryClient();
      client.setQueryData(adminQueryKeys.knowledgeBase(1), KNOWLEDGE_BASE);
      const order: string[] = [];
      vi.mocked(createDocument).mockImplementation(async (_, body) => {
        order.push(`start:${body.name}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
        order.push(`end:${body.name}`);
        if (body.name === 'dup.md') {
          throw new ApiError(409, 'x', { detail: '同じ名前の文書がすでにあります' });
        }
        return knowledgeDocument({ name: body.name, status: 'pending' });
      });
      const result = await renderLoaded(client);

      act(() =>
        result.current.viewProps.onFilesSelected([
          textFile('a.md', '# a'),
          textFile('b.pdf'),
          textFile('dup.md'),
          textFile('empty.txt', ' \n'),
          textFile('c.txt', 'c'),
        ]),
      );
      expect(result.current.viewProps.uploading).toBe(true);

      await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
      expect(result.current.viewProps.uploadResults).toEqual([
        { key: 0, kind: 'success', text: 'a.md：登録しました' },
        { key: 1, kind: 'error', text: 'b.pdf：.txt と .md のファイルだけ登録できます' },
        { key: 2, kind: 'error', text: 'dup.md：同じ名前の文書がすでにあります' },
        { key: 3, kind: 'error', text: 'empty.txt：中身が空です' },
        { key: 4, kind: 'success', text: 'c.txt：登録しました' },
      ]);
      // 並行には送らない（前のファイルが終わってから次を送る）
      expect(order).toEqual([
        'start:a.md',
        'end:a.md',
        'start:dup.md',
        'end:dup.md',
        'start:c.txt',
        'end:c.txt',
      ]);
      expect(createDocument).toHaveBeenNthCalledWith(1, 1, { name: 'a.md', content: '# a' });
      // ナレッジの情報（文書数）を取り直す
      expect(client.getQueryState(adminQueryKeys.knowledgeBase(1))?.isInvalidated).toBe(true);
    });

    it('通信のエラーは「登録できませんでした（エラー番号）」', async () => {
      vi.mocked(createDocument).mockRejectedValue(new ApiError(500, 'x'));
      const result = await renderLoaded();

      act(() => result.current.viewProps.onFilesSelected([textFile('a.md')]));

      await waitFor(() =>
        expect(result.current.viewProps.uploadResults).toEqual([
          { key: 0, kind: 'error', text: 'a.md：登録できませんでした（500）' },
        ]),
      );
    });

    it('401 のときは、残りのファイルを送らない', async () => {
      vi.mocked(createDocument).mockRejectedValue(new ApiError(401, 'x'));
      const result = await renderLoaded();

      act(() => result.current.viewProps.onFilesSelected([textFile('a.md'), textFile('b.md')]));

      await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
      expect(createDocument).toHaveBeenCalledTimes(1);
      expect(result.current.viewProps.uploadResults).toHaveLength(1);
    });

    it('送っている間に選んだファイルは送らない', async () => {
      let resolve: (value: ReturnType<typeof knowledgeDocument>) => void = () => {};
      vi.mocked(createDocument).mockReturnValueOnce(new Promise((r) => (resolve = r)));
      const result = await renderLoaded();

      act(() => result.current.viewProps.onFilesSelected([textFile('a.md')]));
      await waitFor(() => expect(createDocument).toHaveBeenCalledTimes(1));
      act(() => result.current.viewProps.onFilesSelected([textFile('b.md')]));
      await act(async () => resolve(knowledgeDocument({ name: 'a.md' })));

      await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
      expect(createDocument).toHaveBeenCalledTimes(1);
      expect(result.current.viewProps.uploadResults.map((r) => r.text)).toEqual([
        'a.md：登録しました',
      ]);
    });
  });

  describe('削除', () => {
    it('確認のダイアログを出してから DELETE し、ナレッジの情報を取り直す', async () => {
      const client = createTestQueryClient();
      client.setQueryData(adminQueryKeys.knowledgeBase(1), KNOWLEDGE_BASE);
      vi.mocked(deleteDocument).mockResolvedValue(undefined);
      const result = await renderLoaded(client);

      act(() => result.current.viewProps.onDelete(5));
      expect(result.current.viewProps.confirm).toMatchObject({
        title: '文書を削除する',
        message: '「就業規則.md」を削除します。過去の RAG の回答の根拠は残ります',
        confirmLabel: '削除する',
      });
      expect(deleteDocument).not.toHaveBeenCalled();
      vi.mocked(fetchDocuments).mockResolvedValue([ERROR_DOCUMENT]);
      act(() => result.current.viewProps.confirm?.onConfirm());

      await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
      expect(deleteDocument).toHaveBeenCalledWith(1, 5);
      expect(result.current.viewProps.message).toEqual({
        kind: 'success',
        text: '「就業規則.md」を削除しました',
      });
      await waitFor(() => expect(result.current.viewProps.rows).toHaveLength(1));
      expect(client.getQueryState(adminQueryKeys.knowledgeBase(1))?.isInvalidated).toBe(true);
    });

    it('キャンセルしたら削除しない', async () => {
      const result = await renderLoaded();

      act(() => result.current.viewProps.onDelete(5));
      act(() => result.current.viewProps.confirm?.onCancel());

      expect(result.current.viewProps.confirm).toBeNull();
      expect(deleteDocument).not.toHaveBeenCalled();
    });

    it('失敗したら API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(deleteDocument).mockRejectedValue(
        new ApiError(404, 'x', { detail: '文書が見つかりません' }),
      );
      const result = await renderLoaded();

      act(() => result.current.viewProps.onDelete(5));
      act(() => result.current.viewProps.confirm?.onConfirm());

      await waitFor(() =>
        expect(result.current.viewProps.message).toEqual({
          kind: 'error',
          text: '文書が見つかりません',
        }),
      );
      await waitFor(() => expect(fetchDocuments).toHaveBeenCalledTimes(2));
    });
  });

  describe('やり直し', () => {
    it('POST .../retry を呼び、一覧を取り直す', async () => {
      vi.mocked(retryDocument).mockResolvedValue({ ...ERROR_DOCUMENT, status: 'pending' });
      const result = await renderLoaded();
      vi.mocked(fetchDocuments).mockResolvedValue([
        DOCUMENT_READY,
        { ...ERROR_DOCUMENT, status: 'pending', error_message: null },
      ]);

      act(() => result.current.viewProps.onRetry(6));

      await waitFor(() => expect(result.current.viewProps.rows[1].status).toBe('待機中'));
      expect(retryDocument).toHaveBeenCalledWith(1, 6);
      expect(result.current.viewProps.message).toBeNull();
    });

    it('409 のときは、API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(retryDocument).mockRejectedValue(
        new ApiError(409, 'x', { detail: 'エラーになった文書だけやり直せます' }),
      );
      const result = await renderLoaded();

      act(() => result.current.viewProps.onRetry(6));

      await waitFor(() =>
        expect(result.current.viewProps.message).toEqual({
          kind: 'error',
          text: 'エラーになった文書だけやり直せます',
        }),
      );
      await waitFor(() => expect(fetchDocuments).toHaveBeenCalledTimes(2));
    });
  });
});
