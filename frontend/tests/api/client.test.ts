import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, apiFetchStream, setUnauthorizedHandler } from '../../src/api/client';

/** fetch を差し替え、渡されたヘッダーを確かめられるようにする */
function stubFetch(response: () => Response) {
  // 型を fetch に合わせ、mock.calls から init を読めるようにする
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response()));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentHeaders(fetchMock: ReturnType<typeof stubFetch>): Headers {
  return new Headers(fetchMock.mock.calls[0][1]?.headers);
}

describe('apiFetch', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post'])(
    '%s のときは、本文がなくても Content-Type: application/json を付ける',
    async (method) => {
      const fetchMock = stubFetch(() => new Response(null, { status: 204 }));

      await apiFetch('/auth/logout', { method });

      expect(sentHeaders(fetchMock).get('Content-Type')).toBe('application/json');
    },
  );

  it('GET のときは Content-Type を付けない', async () => {
    const fetchMock = stubFetch(() => Response.json({ ok: true }));

    await expect(apiFetch('/health')).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.anything());
    expect(sentHeaders(fetchMock).get('Content-Type')).toBeNull();
    expect(sentHeaders(fetchMock).get('Accept')).toBe('application/json');
  });

  it('204 のときは undefined を返す', async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('エラーのときは、ステータスと detail を持つ ApiError を投げる', async () => {
    stubFetch(() => Response.json({ detail: '今のパスワードが違います' }, { status: 400 }));

    const error = await apiFetch('/auth/password', { method: 'PUT' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).detail).toBe('今のパスワードが違います');
  });

  it('422 のように detail が文字列でないときは、detail を undefined にする', async () => {
    stubFetch(() => Response.json({ detail: [{ loc: ['body'], msg: 'x' }] }, { status: 422 }));
    const error = await apiFetch('/auth/login', { method: 'POST' }).catch((e: unknown) => e);
    expect((error as ApiError).detail).toBeUndefined();
  });

  it('401 のときは、登録した処理を呼ぶ', async () => {
    stubFetch(() => Response.json({ detail: 'ログインしていません' }, { status: 401 }));
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    await expect(apiFetch('/projects')).rejects.toBeInstanceOf(ApiError);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('handleUnauthorized が false のときは、401 でも登録した処理を呼ばない', async () => {
    stubFetch(() => Response.json({ detail: 'x' }, { status: 401 }));
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    await expect(
      apiFetch('/auth/login', { method: 'POST' }, { handleUnauthorized: false }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(handler).not.toHaveBeenCalled();
  });

  it('401 以外のエラーでは、登録した処理を呼ばない', async () => {
    stubFetch(() => Response.json({ detail: 'x' }, { status: 403 }));
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    await expect(apiFetch('/admin/users')).rejects.toBeInstanceOf(ApiError);

    expect(handler).not.toHaveBeenCalled();
  });

  it('登録を外す関数を呼ぶと、401 でも呼ばれなくなる', async () => {
    stubFetch(() => Response.json({ detail: 'x' }, { status: 401 }));
    const handler = vi.fn();
    const unregister = setUnauthorizedHandler(handler);
    unregister();

    await expect(apiFetch('/projects')).rejects.toBeInstanceOf(ApiError);

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('apiFetchStream', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it('POST には Content-Type: application/json を付け、レスポンスの本文（ストリーム）を返す', async () => {
    const fetchMock = stubFetch(() => new Response('{"type":"delta","content":"a"}\n'));
    const controller = new AbortController();

    const stream = await apiFetchStream('/projects/1/conversations/10/messages', {
      method: 'POST',
      body: '{}',
      signal: controller.signal,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/1/conversations/10/messages',
      expect.objectContaining({ signal: controller.signal }),
    );
    expect(sentHeaders(fetchMock).get('Content-Type')).toBe('application/json');
    expect(sentHeaders(fetchMock).get('Accept')).toBe('application/x-ndjson');
    expect(await new Response(stream).text()).toBe('{"type":"delta","content":"a"}\n');
  });

  it('ストリーミングが始まる前のエラーは、detail を持つ ApiError', async () => {
    stubFetch(() =>
      Response.json({ detail: 'このモデルはこのプロジェクトでは使えません' }, { status: 400 }),
    );

    const error = await apiFetchStream('/x', { method: 'POST' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).detail).toBe('このモデルはこのプロジェクトでは使えません');
  });

  it('401 のときは、登録した処理を呼ぶ', async () => {
    stubFetch(() => Response.json({ detail: 'x' }, { status: 401 }));
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    await expect(apiFetchStream('/x', { method: 'POST' })).rejects.toBeInstanceOf(ApiError);

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
