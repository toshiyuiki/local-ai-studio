import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { fetchProject } from '../../../src/services/projects/projectsApi';
import { PROJECT_A, projectResponse, stubApi } from '../../helpers/mockApi';

describe('projectsApi', () => {
  it('fetchProject は GET /api/projects/{id} を呼び、プロジェクトの情報を返す', async () => {
    stubApi({ 'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)) });

    await expect(fetchProject(1)).resolves.toEqual(projectResponse(PROJECT_A));
  });

  it('参加していないプロジェクトは 404 の ApiError', async () => {
    stubApi({});

    await expect(fetchProject(9)).rejects.toMatchObject({ status: 404 });
    await expect(fetchProject(9)).rejects.toBeInstanceOf(ApiError);
  });
});
