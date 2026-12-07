// ユーザー・プロジェクト・LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリの管理の API（20_api_auth_user_project.md の「4.」「5.」、21_api_llm_chat.md の「3.」、22_api_rag.md の「3.」、23_api_image.md の「3.」、25_api_image_search.md の「3.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type {
  AdminUser,
  AuditLog,
  KnowledgeDocument,
  LibraryImage,
} from '../../api/generated/types.gen';

export type {
  AdminLlmModel,
  AdminProject,
  AdminProjectCreateRequest,
  AdminProjectUpdateRequest,
  AdminUser,
  AdminUserCreateRequest,
  AdminUserDetail,
  AdminUserProject,
  AdminUserUpdateRequest,
  AuditLog,
  LlmImportFile,
  LlmImportRequest,
  ProjectFeatures,
  ProjectFeaturesUpdate,
  ProjectLlmModel,
  ProjectLlmModelsUpdateRequest,
  ProjectMember,
  ProjectMemberAddRequest,
} from '../../api/generated/types.gen';

/** ユーザーのロール */
export type UserRole = AdminUser['role'];

// ナレッジの管理の API（22_api_rag.md の「3.」）の型
export type {
  AdminKnowledgeBase,
  KnowledgeBaseCreateRequest,
  KnowledgeBaseUpdateRequest,
  KnowledgeDocument,
  KnowledgeDocumentCreateRequest,
  KnowledgeDocumentRetryRequest,
  ProjectKnowledgeBase,
  ProjectKnowledgeBasesUpdateRequest,
} from '../../api/generated/types.gen';

/** 文書の状態（pending：待機中、processing：処理中、ready：完了、error：エラー） */
export type KnowledgeDocumentStatus = KnowledgeDocument['status'];

// 画像生成モデル・LoRA の管理の API（23_api_image.md の「3.」）の型
export type {
  AdminImageModel,
  AdminLora,
  ProjectImageModel,
  ProjectImageModelsUpdateRequest,
  ProjectLora,
  ProjectLorasUpdateRequest,
} from '../../api/generated/types.gen';

// 画像ライブラリの管理の API（25_api_image_search.md の「3.」）の型
export type {
  ImageLibrary,
  ImageLibraryCreate,
  ImageLibraryUpdate,
  LibraryImage,
  LibraryImageCreate,
  ProjectImageLibrary,
  ProjectImageLibrariesUpdate,
} from '../../api/generated/types.gen';

/** ライブラリの画像の状態（pending：待機中、processing：処理中、ready：完了、error：エラー） */
export type LibraryImageStatus = LibraryImage['status'];

/** 記録する操作の種類（24_api_usage_audit.md の「4.」の表の action） */
export type AuditAction = AuditLog['action'];
