// 画像生成の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 生成はプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const imageQueryKeys = {
  /** 画像生成に関するすべての問い合わせ */
  all: ['images'] as const,
  /** 自分の生成の一覧（GET .../image-generations） */
  generations: (projectId: number) => ['images', projectId, 'generations'] as const,
};
