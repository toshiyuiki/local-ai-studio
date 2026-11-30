// プロジェクトの利用の API（20_api_auth_user_project.md の「3.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type { ProjectFeatures } from '../../api/generated/types.gen';

// features の image_search と GET /api/projects/{id} の image_libraries は、フェーズ7で加わった（25_api_image_search.md の「5.」）
export type {
  ProjectFeatures,
  ProjectImageLibrarySummary,
  ProjectResponse,
} from '../../api/generated/types.gen';

/** AI 機能の種類（ProjectFeatures の項目名） */
export type FeatureKey = keyof ProjectFeatures;
