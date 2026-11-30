import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useConversationListPresenter } from '../../../src/components/conversation-list/useConversationListPresenter';
import { fetchConversations } from '../../../src/services/chat/chatApi';
import { conversation } from '../../helpers/chatStream';
import { fixNow, localTime, restoreNow } from '../../helpers/clock';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/services/chat/chatApi', () => ({ fetchConversations: vi.fn() }));

function renderPresenter() {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { result } = renderHook(() => useConversationListPresenter(1, 'chat'), {
    wrapper: createWrapper({}, queryClient),
  });
  return { result, invalidate };
}

/** 会話の更新日時（helpers の conversation の 2026-11-14T10:00:00Z）の、ブラウザのタイムゾーンでの時刻 */
const TIME = localTime('2026-11-14T10:00:00Z');

describe('useConversationListPresenter', () => {
  beforeEach(() => {
    // 日付で分ける基準の時刻を固定する
    fixNow('2026-11-14T10:01:00Z');
    vi.mocked(fetchConversations).mockReset();
  });

  afterEach(() => {
    restoreNow();
  });

  it('自分の会話を、API の順に、タイトル（なければ「新しい会話」）で並べる', async () => {
    vi.mocked(fetchConversations).mockResolvedValue([conversation(10, 'Docker'), conversation(9)]);

    const { result } = renderPresenter();

    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    expect(fetchConversations).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.newConversationPath).toBe('/projects/1/chat');
    // 一覧を取得した時刻（2026-11-14T10:01Z）を基準に、日付で分ける（会話はどちらも 10:00Z で「今日」）
    expect(result.current.viewProps.groups).toEqual([
      {
        label: '今日',
        items: [
          { id: 10, to: '/projects/1/chat/10', label: 'Docker', description: null, time: TIME },
          { id: 9, to: '/projects/1/chat/9', label: '新しい会話', description: null, time: TIME },
        ],
      },
    ]);
  });

  it('日付で分ける基準は一覧を取得した時刻。日付が変わっても、取り直すまでは分け直さない', async () => {
    vi.mocked(fetchConversations).mockResolvedValue([conversation(10, 'Docker')]);
    const queryClient = createTestQueryClient();
    const { result, rerender } = renderHook(() => useConversationListPresenter(1, 'chat'), {
      wrapper: createWrapper({}, queryClient),
    });
    await waitFor(() => expect(result.current.viewProps.groups[0]?.label).toBe('今日'));

    // 次の日になっても、表示し直すだけでは「今日」のまま
    vi.setSystemTime(new Date('2026-11-15T10:01:00Z'));
    rerender();
    expect(result.current.viewProps.groups[0].label).toBe('今日');

    // 取り直すと「昨日」になる
    act(() => result.current.viewProps.onReload());
    await waitFor(() => expect(result.current.viewProps.groups[0].label).toBe('昨日'));
  });

  it('取得に失敗したら「会話を読み込めませんでした（エラー番号）」で、「再読み込み」で取り直す', async () => {
    vi.mocked(fetchConversations).mockRejectedValueOnce(new ApiError(500, 'x'));

    const { result } = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: '会話を読み込めませんでした（500）',
      }),
    );
    vi.mocked(fetchConversations).mockResolvedValue([]);
    act(() => result.current.viewProps.onReload());
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  });

  it('403（チャットが無効になった）なら、プロジェクトを取り直す', async () => {
    vi.mocked(fetchConversations).mockRejectedValue(new ApiError(403, 'x'));

    const { invalidate } = renderPresenter();

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['projects', 1] }));
  });
});
