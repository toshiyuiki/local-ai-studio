// 3D モデルの問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 3D モデルはプロジェクトごとのため、キーにプロジェクトの ID を入れる
export const model3dQueryKeys = {
  /** 3D モデルに関するすべての問い合わせ */
  all: ['model3d'] as const,
  /** 自分の 3D モデルの一覧（GET .../model3d-items） */
  items: (projectId: number) => ['model3d', projectId, 'items'] as const,
  /** 3D モデルの情報（GET .../model3d-items/{item_id}） */
  item: (projectId: number, itemId: number) => ['model3d', projectId, 'item', itemId] as const,
  /** LLM 用の説明（GET .../model3d-guide。18_screen_model3d.md の「8.」） */
  guide: (projectId: number) => ['model3d', projectId, 'guide'] as const,
};
