import { apiUrl } from '../../api/client';

// ボイスの API のパスと、音のアドレス（28_api_voice.md の「5.」）。
// 画面は <audio> と <a download> で音を読み込む（API の一覧には音の中身を含めない）

/** 使える声の一覧の API のパス（apiFetch に渡す。/projects/{id}/voices） */
export function voicesPath(projectId: number): string {
  return `/projects/${projectId}/voices`;
}

/** ボイスの生成の API のパス（apiFetch に渡す。/projects/{id}/voice-generations） */
export function voiceGenerationsPath(projectId: number): string {
  return `/projects/${projectId}/voice-generations`;
}

/** 生成した音（FLAC）のアドレス（/api/projects/{id}/voice-generations/{generation_id}/audio） */
export function voiceAudioUrl(projectId: number, generationId: number): string {
  return apiUrl(`${voiceGenerationsPath(projectId)}/${generationId}/audio`);
}
