// API を呼ぶ共通処理。/api 配下へのリクエストは Vite のプロキシで backend へ転送される

const API_BASE = '/api';

/**
 * /api より後ろのパス（`/health` など）から、ブラウザで使うアドレス（`/api/health`）を作る。
 * fetch を使わないところ（画像の <img> など）でも使う
 */
export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

// 状態を変えるメソッド。backend が CSRF 対策で Content-Type を確かめるため、必ず application/json を付ける
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** HTTP ステータスがエラーのときに投げるエラー */
export class ApiError extends Error {
  readonly status: number;
  /** レスポンスの本文（JSON として読めた場合はその値、読めなければ undefined） */
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }

  /** 本文の detail が文字列なら返す（FastAPI のエラー形式 {"detail": "..."}。422 は配列なので返さない） */
  get detail(): string | undefined {
    if (typeof this.body === 'object' && this.body !== null && 'detail' in this.body) {
      const { detail } = this.body as { detail: unknown };
      if (typeof detail === 'string') return detail;
    }
    return undefined;
  }
}

/** API が 401 を返したときに呼ぶ処理（ログイン状態の管理が登録する） */
type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

/**
 * API が 401 を返したときに呼ぶ処理を登録する。null で登録を外す。
 * @returns 登録を外す関数（ほかの処理に置き換わっていれば何もしない）
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

/** apiFetch の追加の設定 */
export type ApiFetchOptions = {
  /**
   * 401 のときに、登録した処理を呼ぶか（既定は true）。
   * ログイン・パスワードの変更など、画面の中でエラーを表示する API では false にする
   */
  handleUnauthorized?: boolean;
};

/** 本文の文字列を JSON として読む（空や JSON 以外の場合は undefined） */
function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * /api 配下のパスへリクエストを送る（apiFetch・apiFetchStream で共通）。
 * @param accept 受け取る形式（Accept ヘッダー。呼び出し側が指定していればそちらを使う）
 */
function sendRequest(path: string, init: RequestInit | undefined, accept: string) {
  const url = apiUrl(path);
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', accept);
  }
  const method = (init?.method ?? 'GET').toUpperCase();
  if (STATE_CHANGING_METHODS.has(method)) {
    // 本文がないリクエスト（ログアウトなど）にも付ける
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...init, headers });
}

/** エラーのレスポンスから ApiError を作る。401 なら、登録した処理を呼ぶ */
function toApiError(response: Response, body: unknown, options?: ApiFetchOptions): ApiError {
  if (response.status === 401 && (options?.handleUnauthorized ?? true)) {
    unauthorizedHandler?.();
  }
  const statusText = response.statusText ? ` ${response.statusText}` : '';
  return new ApiError(response.status, `API エラー（${response.status}${statusText}）`, body);
}

/**
 * /api 配下のパスを呼び、JSON を返す（本文がない 204 などは undefined）。
 * @param path `/health` のように /api より後ろのパス
 * @throws ApiError HTTP ステータスがエラー（200 番台以外）のとき
 */
export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  options?: ApiFetchOptions,
): Promise<T> {
  const response = await sendRequest(path, init, 'application/json');
  const body = parseJson(await response.text());

  if (!response.ok) {
    throw toApiError(response, body, options);
  }

  return body as T;
}

/**
 * /api 配下のパスを呼び、本文を文字列のまま返す（text/plain の API。3D モデルの LLM 用の説明など）。
 * @throws ApiError HTTP ステータスがエラー（200 番台以外）のとき（本文は JSON として読めれば body に入れる）
 */
export async function apiFetchText(
  path: string,
  init?: RequestInit,
  options?: ApiFetchOptions,
): Promise<string> {
  const response = await sendRequest(path, init, 'text/plain');
  const text = await response.text();

  if (!response.ok) {
    throw toApiError(response, parseJson(text), options);
  }

  return text;
}

/**
 * /api 配下のパスを呼び、ストリーミングのレスポンスの本文（ReadableStream）を返す
 * （チャットの応答の NDJSON。21_api_llm_chat.md の「5.」）。
 * 状態を変えるメソッドには、apiFetch と同じく Content-Type: application/json を付ける。
 * 停止は init.signal（AbortController）で行う。
 * @throws ApiError ストリーミングが始まる前に、HTTP ステータスがエラー（200 番台以外）を返したとき
 *   （401 は apiFetch と同じく、登録した処理を呼ぶ）
 */
export async function apiFetchStream(
  path: string,
  init?: RequestInit,
  options?: ApiFetchOptions,
): Promise<ReadableStream<Uint8Array>> {
  const response = await sendRequest(path, init, 'application/x-ndjson');

  if (!response.ok) {
    const body = parseJson(await response.text());
    throw toApiError(response, body, options);
  }
  if (!response.body) {
    // 本文のないレスポンスは、空のストリームとして扱う（読む側が「途切れた」と判断する）
    return new ReadableStream<Uint8Array>({ start: (controller) => controller.close() });
  }
  return response.body;
}
