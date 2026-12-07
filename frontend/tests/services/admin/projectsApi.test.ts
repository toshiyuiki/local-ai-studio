import { describe, expect, it } from 'vitest';
import {
  addMember,
  createProject,
  fetchAdminProject,
  fetchAdminProjects,
  fetchMembers,
  removeMember,
  updateProject,
} from '../../../src/services/admin/projectsApi';
import { ADMIN_PROJECT, MEMBER } from '../../helpers/adminFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

describe('admin/projectsApi', () => {
  it('fetchAdminProjects・fetchAdminProject・fetchMembers は GET で取得する', async () => {
    stubApi({
      'GET /api/admin/projects': () => Response.json([ADMIN_PROJECT]),
      'GET /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
      'GET /api/admin/projects/1/members': () => Response.json([MEMBER]),
    });

    await expect(fetchAdminProjects()).resolves.toEqual([ADMIN_PROJECT]);
    await expect(fetchAdminProject(1)).resolves.toEqual(ADMIN_PROJECT);
    await expect(fetchMembers(1)).resolves.toEqual([MEMBER]);
  });

  it('createProject は、入力を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/admin/projects': () => Response.json(ADMIN_PROJECT, { status: 201 }),
    });
    const body = {
      name: 'サンプルプロジェクト',
      description: '説明',
      features: {
        chat: true,
        image: false,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    };

    await expect(createProject(body)).resolves.toEqual(ADMIN_PROJECT);

    const [[, init]] = callsTo(fetchMock, 'POST /api/admin/projects');
    expect(JSON.parse(String(init?.body))).toEqual(body);
  });

  it('updateProject は、変えた項目だけを PATCH で送る', async () => {
    const fetchMock = stubApi({
      'PATCH /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
    });

    await updateProject(1, { features: { image: true }, is_archived: true });

    const [[, init]] = callsTo(fetchMock, 'PATCH /api/admin/projects/1');
    expect(JSON.parse(String(init?.body))).toEqual({
      features: { image: true },
      is_archived: true,
    });
  });

  it('addMember は user_id を POST し、removeMember は DELETE を Content-Type 付きで呼ぶ', async () => {
    const fetchMock = stubApi({
      'POST /api/admin/projects/1/members': () => Response.json(MEMBER, { status: 201 }),
      'DELETE /api/admin/projects/1/members/2': () => noContent(),
    });

    await expect(addMember(1, 2)).resolves.toEqual(MEMBER);
    await expect(removeMember(1, 2)).resolves.toBeUndefined();

    const [[, addInit]] = callsTo(fetchMock, 'POST /api/admin/projects/1/members');
    expect(JSON.parse(String(addInit?.body))).toEqual({ user_id: 2 });
    const [[, removeInit]] = callsTo(fetchMock, 'DELETE /api/admin/projects/1/members/2');
    expect(new Headers(removeInit?.headers).get('Content-Type')).toBe('application/json');
  });
});
