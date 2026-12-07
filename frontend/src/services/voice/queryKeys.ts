// ボイスの問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 声の一覧・生成はプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const voiceQueryKeys = {
  /** ボイスに関するすべての問い合わせ */
  all: ['voice'] as const,
  /** 使える声の一覧（GET .../voices） */
  voices: (projectId: number) => ['voice', projectId, 'voices'] as const,
  /** 自分の生成の一覧（GET .../voice-generations） */
  generations: (projectId: number) => ['voice', projectId, 'generations'] as const,
};
