// ボイスの API（28_api_voice.md の「5.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
export type {
  VoiceGeneration,
  VoiceGenerationCancelRequest,
  VoiceGenerationCreateRequest,
  VoiceInfo,
} from '../../api/generated/types.gen';
