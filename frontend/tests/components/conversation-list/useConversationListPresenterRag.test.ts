import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConversationListPresenter } from '../../../src/components/conversation-list/useConversationListPresenter';
import { fetchRagConversations } from '../../../src/services/rag/ragApi';
import { fixNow, localTime, restoreNow } from '../../helpers/clock';
import { createWrapper } from '../../helpers/queryClient';
import { ragConversation } from '../../helpers/ragStream';

vi.mock('../../../src/services/rag/ragApi', () => ({ fetchRagConversations: vi.fn() }));

/** 会話の更新日時（helpers の ragConversation の 2026-11-19T10:00:00Z）の、ブラウザのタイムゾーンでの時刻 */
const TIME = localTime('2026-11-19T10:00:00Z');

describe('useConversationListPresenter（RAG）', () => {
  beforeEach(() => {
    // 日付で分ける基準の時刻を固定する
    fixNow('2026-11-19T10:01:00Z');
  });

  afterEach(() => {
    restoreNow();
  });

  it('自分の RAG の会話を、名前の下にナレッジの名前を付けて並べる', async () => {
    vi.mocked(fetchRagConversations).mockResolvedValue([
      ragConversation(20, '締め日', { id: 3, name: '社内規程' }),
      ragConversation(19),
    ]);

    const { result } = renderHook(() => useConversationListPresenter(1, 'rag'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    expect(fetchRagConversations).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.newConversationPath).toBe('/projects/1/rag');
    expect(result.current.viewProps.groups).toEqual([
      {
        label: '今日',
        items: [
          {
            id: 20,
            to: '/projects/1/rag/20',
            label: '締め日',
            description: '社内規程',
            time: TIME,
          },
          {
            id: 19,
            to: '/projects/1/rag/19',
            label: '新しい会話',
            description: '社内規程',
            time: TIME,
          },
        ],
      },
    ]);
  });
});
