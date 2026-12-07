import type { AuditLogFilters } from './auditLogsApi';

// 管理画面の問い合わせのキー（TanStack Query。06_frontend_architecture.md の「8.」）。
// 前の部分が一致するキーはまとめて取り直せる（例：projects を取り直すと、詳細とメンバーも取り直す）
export const adminQueryKeys = {
  /** ユーザーの一覧と詳細 */
  users: ['admin', 'users'] as const,
  /** ユーザーの詳細 */
  user: (userId: number) => ['admin', 'users', userId] as const,
  /** プロジェクトの一覧・詳細・メンバー */
  projects: ['admin', 'projects'] as const,
  /** プロジェクトの詳細（前の部分が一致するため、メンバーも含む） */
  project: (projectId: number) => ['admin', 'projects', projectId] as const,
  /** プロジェクトのメンバー */
  members: (projectId: number) => ['admin', 'projects', projectId, 'members'] as const,
  /** プロジェクトで許可している LLM */
  projectLlmModels: (projectId: number) => ['admin', 'projects', projectId, 'llm-models'] as const,
  /** Ollama にある LLM の一覧 */
  llmModels: ['admin', 'llm-models'] as const,
  /** 取り込みのフォルダにある GGUF の一覧（21_api_llm_chat.md の「9.」） */
  llmImports: ['admin', 'llm-imports'] as const,
  /** プロジェクトで許可している画像生成モデル */
  projectImageModels: (projectId: number) =>
    ['admin', 'projects', projectId, 'image-models'] as const,
  /** プロジェクトで許可している LoRA */
  projectLoras: (projectId: number) => ['admin', 'projects', projectId, 'loras'] as const,
  /** ComfyUI にある画像生成モデルの一覧 */
  imageModels: ['admin', 'image-models'] as const,
  /** ComfyUI にある LoRA の一覧 */
  loras: ['admin', 'loras'] as const,
  /** プロジェクトに割り当てたナレッジ */
  projectKnowledgeBases: (projectId: number) =>
    ['admin', 'projects', projectId, 'knowledge-bases'] as const,
  /** ナレッジの一覧・詳細・文書 */
  knowledgeBases: ['admin', 'knowledge-bases'] as const,
  /** ナレッジの詳細（前の部分が一致するため、文書も含む） */
  knowledgeBase: (knowledgeBaseId: number) =>
    ['admin', 'knowledge-bases', knowledgeBaseId] as const,
  /** ナレッジの文書の一覧 */
  documents: (knowledgeBaseId: number) =>
    ['admin', 'knowledge-bases', knowledgeBaseId, 'documents'] as const,
  /** プロジェクトに割り当てた画像ライブラリ */
  projectImageLibraries: (projectId: number) =>
    ['admin', 'projects', projectId, 'image-libraries'] as const,
  /** 画像ライブラリの一覧・詳細・画像 */
  imageLibraries: ['admin', 'image-libraries'] as const,
  /** 画像ライブラリの詳細（前の部分が一致するため、画像も含む） */
  imageLibrary: (libraryId: number) => ['admin', 'image-libraries', libraryId] as const,
  /** 画像ライブラリの画像の一覧 */
  libraryImages: (libraryId: number) => ['admin', 'image-libraries', libraryId, 'images'] as const,
  /** 操作ログ（絞り込みごと。絞り込みを変えたら、別のキーとして最初から読み込む） */
  auditLogs: (filters: AuditLogFilters) => ['admin', 'audit-logs', filters] as const,
};
