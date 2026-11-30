import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  fetchImageModels,
  fetchLoras,
  fetchProjectImageModels,
  fetchProjectLoras,
  updateProjectImageModels,
  updateProjectLoras,
} from '../../../src/services/admin/imageModelsApi';
import { projectImageAllowance } from '../../helpers/adminFixtures';
import { callsTo, stubApi } from '../../helpers/mockApi';

const CHECKPOINT = { name: 'v1-5.safetensors', project_count: 1 };
const LORA = { name: 'lcm.safetensors', project_count: 0 };

describe('admin/imageModelsApi', () => {
  it('一覧と許可を GET で取得する', async () => {
    stubApi({
      'GET /api/admin/image-models': () => Response.json([CHECKPOINT]),
      'GET /api/admin/loras': () => Response.json([LORA]),
      'GET /api/admin/projects/1/image-models': () =>
        Response.json([projectImageAllowance('v1-5.safetensors')]),
      'GET /api/admin/projects/1/loras': () =>
        Response.json([projectImageAllowance('lcm.safetensors')]),
    });

    await expect(fetchImageModels()).resolves.toEqual([CHECKPOINT]);
    await expect(fetchLoras()).resolves.toEqual([LORA]);
    await expect(fetchProjectImageModels(1)).resolves.toEqual([
      projectImageAllowance('v1-5.safetensors'),
    ]);
    await expect(fetchProjectLoras(1)).resolves.toEqual([projectImageAllowance('lcm.safetensors')]);
  });

  it('ComfyUI に接続できないときは 503 の ApiError', async () => {
    stubApi({
      'GET /api/admin/loras': () =>
        Response.json({ detail: 'ComfyUI に接続できません' }, { status: 503 }),
    });

    await expect(fetchLoras()).rejects.toMatchObject({ status: 503 });
    await expect(fetchLoras()).rejects.toBeInstanceOf(ApiError);
  });

  it('updateProjectImageModels・updateProjectLoras は、名前の一覧を JSON で PUT する', async () => {
    const fetchMock = stubApi({
      'PUT /api/admin/projects/1/image-models': () =>
        Response.json([projectImageAllowance('v1-5.safetensors')]),
      'PUT /api/admin/projects/1/loras': () =>
        Response.json([projectImageAllowance('lcm.safetensors')]),
    });

    await expect(updateProjectImageModels(1, ['v1-5.safetensors'])).resolves.toEqual([
      projectImageAllowance('v1-5.safetensors'),
    ]);
    await expect(updateProjectLoras(1, ['lcm.safetensors'])).resolves.toEqual([
      projectImageAllowance('lcm.safetensors'),
    ]);

    const [[, modelInit]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/image-models');
    expect(JSON.parse(String(modelInit?.body))).toEqual({ names: ['v1-5.safetensors'] });
    expect(new Headers(modelInit?.headers).get('Content-Type')).toBe('application/json');
    const [[, loraInit]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/loras');
    expect(JSON.parse(String(loraInit?.body))).toEqual({ names: ['lcm.safetensors'] });
  });
});
