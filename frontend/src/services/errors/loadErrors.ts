import { ApiError } from '../../api/client';

// 利用者の画面の読み込みのエラーの判定と文言（12_screen_chat.md の「3.」「7.」、13_screen_rag.md の「3.」、
// 14_screen_image.md の「3.」、16_screen_image_search.md の「8.」）。チャット・RAG チャット・画像生成・画像ライブラリの画面と、会話の一覧（右のカラム）で共通に使う
// （管理画面は services/admin/errorMessages.ts。403 の文言が違う）

/** 読み込みのエラーが 403（チャット・RAG・画像生成・画像検索が無効になった）か */
export function isForbiddenError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

/**
 * 読み込みに失敗したときの文言
 * @param target 「会話」など（「〜を読み込めませんでした」の前の部分）
 */
export function toLoadErrorMessage(error: unknown, target: string): string {
  if (error instanceof ApiError) return `${target}を読み込めませんでした（${error.status}）`;
  return `${target}を読み込めませんでした（サーバーに接続できませんでした）`;
}

/** 読み込みのエラーが 404（会話がない・画像ライブラリが使えない・管理画面の対象がない）か */
export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** 取得の状態の判定に使う値（TanStack Query の useQuery の結果の一部）。利用者の画面と管理画面で共通 */
export type QueryState = {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
};

/** 読み込み中と表示するか（失敗したあとの取り直し（「再読み込み」）の間も、読み込み中と表示する） */
export function isLoadingQuery(query: Omit<QueryState, 'error'>): boolean {
  return query.isPending || (query.isError && query.isFetching);
}
