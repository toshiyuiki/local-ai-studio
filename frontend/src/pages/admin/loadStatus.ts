import {
  COMFYUI_UNAVAILABLE_MESSAGE,
  isServiceUnavailableError,
  OLLAMA_UNAVAILABLE_MESSAGE,
  toLoadErrorMessage,
} from '../../services/admin/errorMessages';
import { isLoadingQuery, isNotFoundError, type QueryState } from '../../services/errors/loadErrors';

// 管理画面の一覧・詳細で共通に使う Model（取得の状態を、表示の状態に変える）

/** 取得の状態（読み込めたときは null） */
export type LoadStatus =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'notFound' };

/**
 * 取得の状態を、表示の状態に変える
 * @param target エラーの文言に使う名前（「ユーザーの一覧」など）
 */
export function toLoadStatus(query: QueryState, target: string): LoadStatus | null {
  if (isLoadingQuery(query)) return { kind: 'loading' };
  if (query.isError) {
    if (isNotFoundError(query.error)) return { kind: 'notFound' };
    return { kind: 'error', message: toLoadErrorMessage(query.error, target) };
  }
  return null;
}

/**
 * Ollama・ComfyUI を呼ぶ API の取得の状態を、表示の状態に変える。
 * 503 は「（unavailableMessage）（503）」にする
 */
function toServiceLoadStatus(
  query: QueryState,
  target: string,
  unavailableMessage: string,
): LoadStatus | null {
  const status = toLoadStatus(query, target);
  if (status?.kind === 'error' && isServiceUnavailableError(query.error)) {
    return { kind: 'error', message: `${unavailableMessage}（503）` };
  }
  return status;
}

/**
 * Ollama を呼ぶ API（LLM の一覧）の取得の状態を、表示の状態に変える。
 * 503 は「Ollama に接続できません（503）」にする（12_screen_chat.md の「2.」）
 */
export function toOllamaLoadStatus(query: QueryState, target: string): LoadStatus | null {
  return toServiceLoadStatus(query, target, OLLAMA_UNAVAILABLE_MESSAGE);
}

/**
 * ComfyUI を呼ぶ API（画像生成モデル・LoRA の一覧）の取得の状態を、表示の状態に変える。
 * 503 は「ComfyUI に接続できません（503）」にする（14_screen_image.md の「2.」）
 */
export function toComfyUILoadStatus(query: QueryState, target: string): LoadStatus | null {
  return toServiceLoadStatus(query, target, COMFYUI_UNAVAILABLE_MESSAGE);
}
