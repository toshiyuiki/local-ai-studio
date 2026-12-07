import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { voiceAudioUrl } from '../../../src/services/voice/paths';
import { voiceQueryKeys } from '../../../src/services/voice/queryKeys';
import type { VoiceGenerationCreateRequest } from '../../../src/services/voice/types';
import {
  cancelVoiceGeneration,
  createVoiceGeneration,
  deleteVoiceGeneration,
  fetchVoiceGenerations,
  fetchVoices,
} from '../../../src/services/voice/voiceApi';
import { VOICES, queuedVoiceGeneration, voiceGeneration } from '../../helpers/voiceFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

const REQUEST: VoiceGenerationCreateRequest = {
  text: 'こんにちは。',
  voice: 'jvnv-F1-jp',
  style: 'Neutral',
  speed: 1,
  style_weight: 1,
  pitch: 1,
};

describe('voice/voiceApi', () => {
  it('使える声の一覧を GET で取得する', async () => {
    stubApi({ 'GET /api/projects/1/voices': () => Response.json(VOICES) });

    await expect(fetchVoices(1)).resolves.toEqual(VOICES);
  });

  it('声の一覧を読めないときは ApiError（503）', async () => {
    stubApi({
      'GET /api/projects/1/voices': () =>
        Response.json({ detail: 'ボイスのサービスに接続できません' }, { status: 503 }),
    });

    const error = await fetchVoices(1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
  });

  it('自分の生成の一覧を GET で取得する', async () => {
    stubApi({
      'GET /api/projects/1/voice-generations': () => Response.json([voiceGeneration()]),
    });

    await expect(fetchVoiceGenerations(1)).resolves.toEqual([voiceGeneration()]);
  });

  it('生成を作るときは、本文を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/voice-generations': () =>
        Response.json(queuedVoiceGeneration(), { status: 201 }),
    });

    await expect(createVoiceGeneration(1, REQUEST)).resolves.toEqual(queuedVoiceGeneration());
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/voice-generations');
    expect(JSON.parse(String(init?.body))).toEqual(REQUEST);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('生成を作れないときは ApiError（400 の detail を読める）', async () => {
    stubApi({
      'POST /api/projects/1/voice-generations': () =>
        Response.json({ detail: '声「x」が見つかりません' }, { status: 400 }),
    });

    const error = await createVoiceGeneration(1, REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).detail).toBe('声「x」が見つかりません');
  });

  it('取り消しは本文 {} を POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/voice-generations/12/cancel': () =>
        Response.json(voiceGeneration({ status: 'canceled' })),
    });

    await cancelVoiceGeneration(1, 12);
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/voice-generations/12/cancel');
    expect(JSON.parse(String(init?.body))).toEqual({});
  });

  it('削除は DELETE を送る（204）', async () => {
    const fetchMock = stubApi({
      'DELETE /api/projects/1/voice-generations/12': () => noContent(),
    });

    await expect(deleteVoiceGeneration(1, 12)).resolves.toBeUndefined();
    expect(callsTo(fetchMock, 'DELETE /api/projects/1/voice-generations/12')).toHaveLength(1);
  });

  it('音のアドレスと、問い合わせのキー', () => {
    expect(voiceAudioUrl(1, 12)).toBe('/api/projects/1/voice-generations/12/audio');
    expect(voiceQueryKeys.voices(1)).toEqual(['voice', 1, 'voices']);
    expect(voiceQueryKeys.generations(1)).toEqual(['voice', 1, 'generations']);
  });
});
