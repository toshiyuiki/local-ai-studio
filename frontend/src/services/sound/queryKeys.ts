// 効果音の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 生成はプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const soundQueryKeys = {
  /** 効果音に関するすべての問い合わせ */
  all: ['sound'] as const,
  /** 自分の生成の一覧（GET .../sound-generations） */
  generations: (projectId: number) => ['sound', projectId, 'generations'] as const,
};
