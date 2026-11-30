// チャットの API（21_api_llm_chat.md の「5.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type { ChatMessage } from '../../api/generated/types.gen';

export type {
  ChatMessage,
  ChatMessageCreateRequest,
  ChatStreamDelta,
  ChatStreamDone,
  ChatStreamError,
  ChatStreamLine,
  ChatStreamStart,
  Conversation,
  ConversationCreateRequest,
  ConversationDetail,
  ConversationUpdateRequest,
} from '../../api/generated/types.gen';

/** メッセージの送り手（user：ユーザーの入力、assistant：LLM の応答） */
export type ChatMessageRole = ChatMessage['role'];

/** メッセージの状態（completed：完了、interrupted：止めた・通信が切れた、error：Ollama のエラー） */
export type ChatMessageStatus = ChatMessage['status'];
