// 画像検索（利用者の画像ライブラリ）の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// プロジェクトの情報（projectQueryKeys）とは前の部分を分ける（プロジェクトの情報を取り直したときに、画像の一覧まで取り直さないため）
export const imageSearchQueryKeys = {
  /** 画像検索に関するすべての問い合わせ */
  all: ['image-search'] as const,
  /** ライブラリの画像の一覧（GET /api/projects/{id}/image-libraries/{library_id}/images。ライブラリごと） */
  libraryImages: (projectId: number, libraryId: number) =>
    ['image-search', projectId, 'libraries', libraryId, 'images'] as const,
};
