import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { soundAudioUrl } from '../../../src/services/sound/paths';
import { soundQueryKeys } from '../../../src/services/sound/queryKeys';
import {
  cancelSoundGeneration,
  createSoundGeneration,
  deleteSoundGeneration,
  fetchSoundGenerations,
} from '../../../src/services/sound/soundApi';
import type { SoundGenerationCreateRequest } from '../../../src/services/sound/types';
import { queuedSoundGeneration, soundGeneration } from '../../helpers/soundFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

const REQUEST: SoundGenerationCreateRequest = {
  prompt: 'three knocks on a wooden door',
  negative_prompt: '',
  seconds: 3,
  steps: 25,
  seed: null,
};

describe('sound/soundApi', () => {
  it('自分の生成の一覧を GET で取得する', async () => {
    stubApi({
      'GET /api/projects/1/sound-generations': () => Response.json([soundGeneration()]),
    });

    await expect(fetchSoundGenerations(1)).resolves.toEqual([soundGeneration()]);
  });

  it('生成を作るときは、本文を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/sound-generations': () =>
        Response.json(queuedSoundGeneration(), { status: 201 }),
    });

    await expect(createSoundGeneration(1, REQUEST)).resolves.toEqual(queuedSoundGeneration());
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/sound-generations');
    expect(JSON.parse(String(init?.body))).toEqual(REQUEST);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('生成を作れないときは ApiError（409 の detail を読める）', async () => {
    stubApi({
      'POST /api/projects/1/sound-generations': () =>
        Response.json(
          { detail: '生成の待ちは 3 件までです。終わるまで待ってください' },
          { status: 409 },
        ),
    });

    const error = await createSoundGeneration(1, REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).detail).toBe('生成の待ちは 3 件までです。終わるまで待ってください');
  });

  it('取り消しは本文 {} を POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/sound-generations/7/cancel': () =>
        Response.json(soundGeneration({ status: 'canceled' })),
    });

    await cancelSoundGeneration(1, 7);
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/sound-generations/7/cancel');
    expect(JSON.parse(String(init?.body))).toEqual({});
  });

  it('削除は DELETE を送る（204）', async () => {
    const fetchMock = stubApi({
      'DELETE /api/projects/1/sound-generations/7': () => noContent(),
    });

    await expect(deleteSoundGeneration(1, 7)).resolves.toBeUndefined();
    expect(callsTo(fetchMock, 'DELETE /api/projects/1/sound-generations/7')).toHaveLength(1);
  });

  it('音のアドレスと、問い合わせのキー', () => {
    expect(soundAudioUrl(1, 7)).toBe('/api/projects/1/sound-generations/7/audio');
    expect(soundQueryKeys.generations(1)).toEqual(['sound', 1, 'generations']);
  });
});
