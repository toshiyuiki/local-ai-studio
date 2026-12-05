import type { SoundGeneration } from '../../src/services/sound/types';

// 効果音のテストで使うデータ（27_api_sound.md の「5.」の生成の情報の形）

/** 生成の情報（完了。overrides で変える） */
export function soundGeneration(overrides: Partial<SoundGeneration> = {}): SoundGeneration {
  return {
    id: 7,
    status: 'completed',
    queue_position: null,
    prompt: 'three knocks on a wooden door',
    negative_prompt: '',
    seconds: 3,
    steps: 25,
    seed: 42,
    audio_size: 183000,
    error_message: null,
    created_at: '2026-12-05T01:00:00Z',
    started_at: '2026-12-05T01:00:05Z',
    finished_at: '2026-12-05T01:01:25Z',
    ...overrides,
  };
}

/** 待ちの生成 */
export function queuedSoundGeneration(overrides: Partial<SoundGeneration> = {}): SoundGeneration {
  return soundGeneration({
    status: 'queued',
    queue_position: 0,
    audio_size: null,
    started_at: null,
    finished_at: null,
    ...overrides,
  });
}

/** 生成中の生成 */
export function runningSoundGeneration(overrides: Partial<SoundGeneration> = {}): SoundGeneration {
  return soundGeneration({
    status: 'running',
    audio_size: null,
    finished_at: null,
    ...overrides,
  });
}
