// プロジェクトの利用の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）
export const projectQueryKeys = {
  /** プロジェクトの利用に関するすべての問い合わせ */
  all: ['projects'] as const,
  /** プロジェクトの情報（GET /api/projects/{project_id}） */
  detail: (projectId: number) => ['projects', projectId] as const,
};
