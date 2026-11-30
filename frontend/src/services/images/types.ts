// 画像生成の API（23_api_image.md の「6.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type { ImageGeneration } from '../../api/generated/types.gen';

export type {
  ImageGeneration,
  ImageGenerationCancelRequest,
  ImageGenerationCreateRequest,
} from '../../api/generated/types.gen';

/** サンプラー（スケジューラーは backend が決める） */
export type ImageSampler = ImageGeneration['sampler'];
