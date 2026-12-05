import { apiUrl } from '../../api/client';

// 効果音の API のパスと、音のアドレス（27_api_sound.md の「5.」）。
// 画面は <audio> と <a download> で音を読み込む（API の一覧には音の中身を含めない）

/** 効果音の生成の API のパス（apiFetch に渡す。/projects/{id}/sound-generations） */
export function soundGenerationsPath(projectId: number): string {
  return `/projects/${projectId}/sound-generations`;
}

/** 生成した音（FLAC）のアドレス（/api/projects/{id}/sound-generations/{generation_id}/audio） */
export function soundAudioUrl(projectId: number, generationId: number): string {
  return apiUrl(`${soundGenerationsPath(projectId)}/${generationId}/audio`);
}
