// 効果音の API（27_api_sound.md の「5.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
export type {
  SoundGeneration,
  SoundGenerationCancelRequest,
  SoundGenerationCreateRequest,
} from '../../api/generated/types.gen';
