// RAG の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// チャットの会話とは別のキーにする（13_screen_rag.md の「4.」）。会話はプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const ragQueryKeys = {
  /** RAG に関するすべての問い合わせ */
  all: ['rag'] as const,
  /** 自分の RAG の会話の一覧（GET .../rag/conversations） */
  conversations: (projectId: number) => ['rag', projectId, 'conversations'] as const,
  /** RAG の会話の情報とメッセージ（GET .../rag/conversations/{conversation_id}） */
  conversation: (projectId: number, conversationId: number) =>
    ['rag', projectId, 'conversation', conversationId] as const,
};
