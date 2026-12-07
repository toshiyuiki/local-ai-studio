import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  deleteLlmModel,
  fetchLlmImportFiles,
  fetchLlmModels,
  fetchProjectLlmModels,
  importLlmFile,
  updateProjectLlmModels,
} from '../../../src/services/admin/llmModelsApi';
import { LLM_QWEN, projectLlmModel } from '../../helpers/adminFixtures';
import { callsTo, stubApi } from '../../helpers/mockApi';

describe('admin/llmModelsApi', () => {
  it('fetchLlmModels・fetchProjectLlmModels は GET で取得する', async () => {
    stubApi({
      'GET /api/admin/llm-models': () => Response.json([LLM_QWEN]),
      'GET /api/admin/projects/1/llm-models': () =>
        Response.json([projectLlmModel('qwen2.5:0.5b')]),
    });

    await expect(fetchLlmModels()).resolves.toEqual([LLM_QWEN]);
    await expect(fetchProjectLlmModels(1)).resolves.toEqual([projectLlmModel('qwen2.5:0.5b')]);
  });

  it('fetchLlmModels は、Ollama に接続できないとき 503 の ApiError', async () => {
    stubApi({
      'GET /api/admin/llm-models': () =>
        Response.json({ detail: 'Ollama に接続できません' }, { status: 503 }),
    });

    await expect(fetchLlmModels()).rejects.toMatchObject({ status: 503 });
    await expect(fetchLlmModels()).rejects.toBeInstanceOf(ApiError);
  });

  it('updateProjectLlmModels は、名前の一覧を JSON で PUT する', async () => {
    const fetchMock = stubApi({
      'PUT /api/admin/projects/1/llm-models': () => Response.json([projectLlmModel('gemma3:270m')]),
    });

    await expect(updateProjectLlmModels(1, ['gemma3:270m'])).resolves.toEqual([
      projectLlmModel('gemma3:270m'),
    ]);

    const [[, init]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/llm-models');
    expect(JSON.parse(String(init?.body))).toEqual({ names: ['gemma3:270m'] });
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('deleteLlmModel は、名前全体をエンコードして DELETE する（「/」を含む名前も）', async () => {
    const fetchMock = stubApi({
      'DELETE /api/admin/llm-models/hf.co%2Fuser%2Fmodel%3AQ4_K_M': () =>
        new Response(null, { status: 204 }),
    });

    await expect(deleteLlmModel('hf.co/user/model:Q4_K_M')).resolves.toBeUndefined();
    expect(
      callsTo(fetchMock, 'DELETE /api/admin/llm-models/hf.co%2Fuser%2Fmodel%3AQ4_K_M'),
    ).toHaveLength(1);
  });

  it('fetchLlmImportFiles は GET で取得し、importLlmFile は本文を JSON で POST する', async () => {
    const file = { file_name: 'q.gguf', size: 10, modified_at: '2026-12-08T00:00:00Z' };
    const fetchMock = stubApi({
      'GET /api/admin/llm-imports': () => Response.json([file]),
      'POST /api/admin/llm-imports': () => Response.json(LLM_QWEN, { status: 201 }),
    });

    await expect(fetchLlmImportFiles()).resolves.toEqual([file]);
    await expect(importLlmFile({ file_name: 'q.gguf', model_name: 'q' })).resolves.toEqual(
      LLM_QWEN,
    );
    const [[, init]] = callsTo(fetchMock, 'POST /api/admin/llm-imports');
    expect(JSON.parse(String(init?.body))).toEqual({ file_name: 'q.gguf', model_name: 'q' });
  });
});
