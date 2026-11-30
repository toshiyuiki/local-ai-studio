// 認証 API（20_api_auth_user_project.md の「2. 認証」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type { MeProject, MeUser } from '../../api/generated/types.gen';

export type {
  LoginRequest,
  MeResponse,
  PasswordChangeRequest,
  ProjectFeatures,
} from '../../api/generated/types.gen';

/** ログイン中のユーザー */
export type AuthUser = MeUser;

/** ユーザーのロール */
export type UserRole = MeUser['role'];

/** 参加しているプロジェクト */
export type AuthProject = MeProject;
