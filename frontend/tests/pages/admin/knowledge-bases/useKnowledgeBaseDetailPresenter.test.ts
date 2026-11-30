import { act, renderHook, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useKnowledgeBaseDetailPresenter } from '../../../../src/pages/admin/knowledge-bases/useKnowledgeBaseDetailPresenter';
import {
  fetchKnowledgeBase,
  updateKnowledgeBase,
} from '../../../../src/services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { KNOWLEDGE_BASE } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  fetchKnowledgeBase: vi.fn(),
  updateKnowledgeBase: vi.fn(),
}));

function renderPresenter(path = '/admin/knowledge-bases/1', client = createTestQueryClient()) {
  return renderHook(() => useKnowledgeBaseDetailPresenter(), {
    wrapper: createWrapper({ pattern: '/admin/knowledge-bases/:knowledgeBaseId', path }, client),
  });
}

/** ナレッジを読み込むのを待つ */
async function renderLoaded(client: QueryClient = createTestQueryClient()) {
  const { result } = renderPresenter('/admin/knowledge-bases/1', client);
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useKnowledgeBaseDetailPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchKnowledgeBase).mockResolvedValue(KNOWLEDGE_BASE);
  });

  it('読み込んだナレッジを基本の情報に入れ、文書の区画に ID を渡す', async () => {
    const result = await renderLoaded();

    expect(fetchKnowledgeBase).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.basic).toMatchObject({
      name: '社内規程',
      description: '就業規則・経費精算のルール',
      canSave: false,
    });
    expect(result.current.viewProps.archive?.archived).toBe(false);
    expect(result.current.documents).toEqual({ knowledgeBaseId: 1 });
  });

  it('アドレスの ID が数でなければ、取得せずに「見つからない」とする', () => {
    const { result } = renderPresenter('/admin/knowledge-bases/abc');

    expect(result.current.viewProps.status).toEqual({ kind: 'notFound' });
    expect(result.current.documents).toBeNull();
    expect(fetchKnowledgeBase).not.toHaveBeenCalled();
  });

  it('404 のときは「見つからない」とする', async () => {
    vi.mocked(fetchKnowledgeBase).mockRejectedValue(new ApiError(404, 'x'));
    const { result } = renderPresenter();

    await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
  });

  it('変えた項目だけを PATCH し、成功したら「保存しました」。関係するキャッシュを最新にする', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(3), { id: 3 });
    client.setQueryData(adminQueryKeys.knowledgeBases, [KNOWLEDGE_BASE]);
    client.setQueryData(adminQueryKeys.projectKnowledgeBases(3), []);
    const updated = { ...KNOWLEDGE_BASE, name: '新しい名前' };
    vi.mocked(updateKnowledgeBase).mockResolvedValue(updated);
    const result = await renderLoaded(client);

    act(() => result.current.viewProps.basic?.onNameChange('新しい名前'));
    expect(result.current.viewProps.basic?.canSave).toBe(true);
    act(() => result.current.viewProps.basic?.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.basic?.message).toEqual({
        kind: 'success',
        text: '保存しました',
      }),
    );
    expect(updateKnowledgeBase).toHaveBeenCalledWith(1, { name: '新しい名前' });
    expect(result.current.viewProps.basic?.name).toBe('新しい名前');
    expect(result.current.viewProps.basic?.canSave).toBe(false);
    expect(client.getQueryData(projectQueryKeys.detail(3))).toBeUndefined();
    expect(client.getQueryState(adminQueryKeys.knowledgeBases)?.isInvalidated).toBe(true);
    expect(client.getQueryState(adminQueryKeys.projectKnowledgeBases(3))?.isInvalidated).toBe(true);
  });

  it('名称が空なら送らずにエラーを渡す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.basic?.onNameChange(''));
    act(() => result.current.viewProps.basic?.onSave());

    expect(result.current.viewProps.basic?.fieldErrors).toEqual({
      name: '名称を入力してください',
    });
    expect(updateKnowledgeBase).not.toHaveBeenCalled();
  });

  it('保存の 409 は、API のメッセージを出す', async () => {
    vi.mocked(updateKnowledgeBase).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'このナレッジ名はすでに使われています' }),
    );
    const result = await renderLoaded();

    act(() => result.current.viewProps.basic?.onNameChange('重複'));
    act(() => result.current.viewProps.basic?.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.basic?.message).toEqual({
        kind: 'error',
        text: 'このナレッジ名はすでに使われています',
      }),
    );
  });

  it('アーカイブは確認のダイアログを出してから送り、成功したらお知らせを出す', async () => {
    vi.mocked(updateKnowledgeBase).mockResolvedValue({ ...KNOWLEDGE_BASE, is_archived: true });
    const result = await renderLoaded();

    act(() => result.current.viewProps.archive?.onArchive());
    expect(result.current.viewProps.confirm).toMatchObject({
      title: 'ナレッジをアーカイブする',
      message: 'このナレッジは RAG チャットで使えなくなります。文書は残り、解除すれば元に戻ります',
      confirmLabel: 'アーカイブする',
    });
    expect(updateKnowledgeBase).not.toHaveBeenCalled();
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.archive?.archived).toBe(true));
    expect(updateKnowledgeBase).toHaveBeenCalledWith(1, { is_archived: true });
    expect(result.current.viewProps.archive?.message).toEqual({
      kind: 'success',
      text: 'アーカイブしました',
    });
    expect(result.current.viewProps.confirm).toBeNull();
  });

  it('アーカイブの解除は、確認せずに送る', async () => {
    vi.mocked(fetchKnowledgeBase).mockResolvedValue({ ...KNOWLEDGE_BASE, is_archived: true });
    vi.mocked(updateKnowledgeBase).mockResolvedValue(KNOWLEDGE_BASE);
    const result = await renderLoaded();

    act(() => result.current.viewProps.archive?.onUnarchive());

    await waitFor(() =>
      expect(result.current.viewProps.archive?.message).toEqual({
        kind: 'success',
        text: 'アーカイブを解除しました',
      }),
    );
    expect(updateKnowledgeBase).toHaveBeenCalledWith(1, { is_archived: false });
    expect(result.current.viewProps.archive?.archived).toBe(false);
  });
});
