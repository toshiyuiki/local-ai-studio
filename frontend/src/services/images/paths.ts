import { apiUrl } from '../../api/client';

// 画像生成の画像のアドレス（23_api_image.md の「6.」の「画像の取得」）。
// 画面は <img> で1枚ずつ読み込む（API の一覧には画像の中身を含めない）

/** 生成した画像のアドレス（/api/projects/{id}/generated-images/{image_id}） */
export function generatedImageUrl(projectId: number, imageId: number): string {
  return apiUrl(`/projects/${projectId}/generated-images/${imageId}`);
}
