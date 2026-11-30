// チャットの問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 会話はプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const chatQueryKeys = {
  /** チャットに関するすべての問い合わせ */
  all: ['chat'] as const,
  /** 自分の会話の一覧（GET .../conversations） */
  conversations: (projectId: number) => ['chat', projectId, 'conversations'] as const,
  /** 会話の情報とメッセージ（GET .../conversations/{conversation_id}） */
  conversation: (projectId: number, conversationId: number) =>
    ['chat', projectId, 'conversation', conversationId] as const,
};
