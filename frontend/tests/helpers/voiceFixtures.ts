import type { VoiceGeneration, VoiceInfo } from '../../src/services/voice/types';

// ボイスのテストで使うデータ（28_api_voice.md の「5.」の生成の情報の形）

/** 声の一覧（GET .../voices。jvnv の 2 つ） */
export const VOICES: VoiceInfo[] = [
  { name: 'jvnv-F1-jp', styles: ['Angry', 'Happy', 'Neutral', 'Sad'] },
  { name: 'jvnv-M1-jp', styles: ['Happy', 'Neutral', 'Surprise'] },
];

/** 生成の情報（完了。overrides で変える） */
export function voiceGeneration(overrides: Partial<VoiceGeneration> = {}): VoiceGeneration {
  return {
    id: 12,
    status: 'completed',
    queue_position: null,
    text: '本日の会議は午後三時からです。',
    voice: 'jvnv-F1-jp',
    style: 'Happy',
    speed: 1,
    style_weight: 1,
    pitch: 1,
    audio_size: 212000,
    audio_seconds: 4.2,
    error_message: null,
    created_at: '2026-12-05T01:00:00Z',
    started_at: '2026-12-05T01:00:02Z',
    finished_at: '2026-12-05T01:00:09Z',
    ...overrides,
  };
}

/** 待ちの生成 */
export function queuedVoiceGeneration(overrides: Partial<VoiceGeneration> = {}): VoiceGeneration {
  return voiceGeneration({
    status: 'queued',
    queue_position: 0,
    audio_size: null,
    audio_seconds: null,
    started_at: null,
    finished_at: null,
    ...overrides,
  });
}

/** 生成中の生成 */
export function runningVoiceGeneration(overrides: Partial<VoiceGeneration> = {}): VoiceGeneration {
  return voiceGeneration({
    status: 'running',
    audio_size: null,
    audio_seconds: null,
    finished_at: null,
    ...overrides,
  });
}
