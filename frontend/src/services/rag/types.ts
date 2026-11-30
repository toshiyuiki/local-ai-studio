// RAG の会話の API（22_api_rag.md の「6.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
export type {
  ChatMessageCreateRequest,
  ChatStreamDelta,
  ConversationUpdateRequest,
  MessageSource,
  RagConversation,
  RagConversationCreateRequest,
  RagConversationDetail,
  RagConversationKnowledgeBase,
  RagMessage,
  RagStreamDone,
  RagStreamError,
  RagStreamLine,
  RagStreamSources,
  RagStreamStart,
} from '../../api/generated/types.gen';
