import { render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { AuthProject as MeProject, MeResponse } from '../../src/services/auth/types';
import type { ProjectResponse } from '../../src/services/projects/types';
import App from '../../src/App';
import { createTestQueryClient } from './queryClient';

/** テストで使うプロジェクト（自分の情報の projects の形。名前の順） */
export const PROJECT_A: MeProject = {
  id: 1,
  name: 'Aプロジェクト',
  features: {
    chat: true,
    image: true,
    rag: false,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
};
export const PROJECT_B: MeProject = {
  id: 2,
  name: 'Bプロジェクト',
  features: {
    chat: false,
    image: true,
    rag: true,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
};

/** テストで使うログイン中のユーザー（管理者。参加しているプロジェクトなし） */
export const ADMIN_ME: MeResponse = {
  user: { id: 1, login_id: 'admin', display_name: '管理者さん', role: 'admin' },
  projects: [],
};

/** テストで使うログイン中のユーザー（一般ユーザー。参加しているプロジェクトなし） */
export const USER_ME: MeResponse = {
  user: { id: 2, login_id: 'taro', display_name: '山田太郎', role: 'user' },
  projects: [],
};

/** 一般ユーザーで、プロジェクト A・B に参加している */
export const MEMBER_ME: MeResponse = { ...USER_ME, projects: [PROJECT_A, PROJECT_B] };

/** GET /api/projects/{id} のレスポンス（自分の情報のプロジェクトから作る） */
export function projectResponse(project: MeProject): ProjectResponse {
  return {
    ...project,
    description: `${project.name}の説明`,
    llm_models: [],
    knowledge_bases: [],
    image_models: [],
    loras: [],
    image_libraries: [],
  };
}

/** 401 のレスポンス（backend の未ログイン時の形） */
export function unauthorized(detail = 'ログインしていません'): Response {
  return Response.json({ detail }, { status: 401 });
}

/** 本文のない 204 のレスポンス */
export function noContent(): Response {
  return new Response(null, { status: 204 });
}

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

/**
 * fetch を、「メソッド パス」（例：`GET /api/auth/me`）ごとの処理に差し替える。
 * 登録していないパスは 404 を返す。`/api/health` は登録しなければ正常を返す
 */
export function stubApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = routes[`${method} ${url}`];
    if (handler) return handler(init);
    if (method === 'GET' && url === '/api/health') {
      return Response.json({ status: 'ok', db: 'ok' });
    }
    return Response.json({ detail: 'Not Found' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** fetch の呼び出しのうち、指定した「メソッド パス」のものを返す */
export function callsTo(fetchMock: ReturnType<typeof stubApi>, key: string) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    return `${method} ${String(input)}` === key;
  });
}

/** App を、指定したパスで表示する（テストごとに新しい QueryClient を使う） */
export function renderApp(path = '/') {
  const queryClient = createTestQueryClient();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}
