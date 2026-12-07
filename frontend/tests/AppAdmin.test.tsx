import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AdminProject, AdminUser, ProjectMember } from '../src/services/admin/types';
import type { MeResponse } from '../src/services/auth/types';
import {
  ADMIN_PROJECT,
  ADMIN_USER,
  LLM_GEMMA,
  LLM_QWEN,
  SELF_ADMIN_USER,
  projectImageAllowance,
  projectLlmModel,
} from './helpers/adminFixtures';
import { ADMIN_ME, USER_ME, callsTo, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：管理画面の主要な流れ（11_screen_user_project.md の「9.」）

const NOW = '2026-11-14T10:00:00+09:00';

describe('管理画面の権限', () => {
  it('一般ユーザーが /admin を開くと「この画面を表示する権限がありません」と表示し、管理者の API は呼ばない', async () => {
    const fetchMock = stubApi({ 'GET /api/auth/me': () => Response.json(USER_ME) });

    renderApp('/admin/users');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'この画面を表示する権限がありません',
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, 'GET /api/admin/users')).toHaveLength(0);
  });

  it('ユーザーメニューの「管理画面」は管理者だけに出て、選ぶとシステムの状態の画面へ移る', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });
    const user = userEvent.setup();

    renderApp('/account/password');
    await user.click(await screen.findByRole('button', { name: /管理者さん/ }));
    await user.click(screen.getByRole('menuitem', { name: '管理画面' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'システムの状態' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '管理メニュー' })).toBeInTheDocument();
  });

  it('一般ユーザーのユーザーメニューには「管理画面」がない', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(USER_ME) });
    const user = userEvent.setup();

    renderApp('/account/password');
    await user.click(await screen.findByRole('button', { name: /山田太郎/ }));

    expect(screen.queryByRole('menuitem', { name: '管理画面' })).not.toBeInTheDocument();
  });
});

describe('ユーザーの追加', () => {
  it('追加すると一覧に出る。ログイン ID が使われているとき（409）はダイアログの中にメッセージを出す', async () => {
    const users: AdminUser[] = [SELF_ADMIN_USER];
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/users': () => Response.json(users),
      'POST /api/admin/users': (init) => {
        const body = JSON.parse(String(init?.body)) as { login_id: string; display_name: string };
        if (users.some((u) => u.login_id === body.login_id)) {
          return Response.json(
            { detail: 'このログイン ID はすでに使われています' },
            { status: 409 },
          );
        }
        const created: AdminUser = { ...ADMIN_USER, ...body, id: users.length + 1 };
        users.push(created);
        return Response.json(created, { status: 201 });
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/users');
    await screen.findByRole('link', { name: 'admin' });

    // 409
    await user.click(screen.getByRole('button', { name: 'ユーザーを追加' }));
    const dialog = screen.getByRole('dialog', { name: 'ユーザーを追加' });
    await user.type(within(dialog).getByLabelText('ログイン ID'), 'admin');
    await user.type(within(dialog).getByLabelText('表示名'), '別の管理者');
    await user.type(within(dialog).getByLabelText('パスワード'), 'password123');
    await user.click(within(dialog).getByRole('button', { name: '追加する' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'このログイン ID はすでに使われています',
    );

    // ログイン ID を変えて追加する
    await user.clear(within(dialog).getByLabelText('ログイン ID'));
    await user.type(within(dialog).getByLabelText('ログイン ID'), 'yamada');
    await user.click(within(dialog).getByRole('button', { name: '追加する' }));

    expect(await screen.findByRole('link', { name: 'yamada' })).toHaveAttribute(
      'href',
      '/admin/users/2',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('ユーザー「yamada」を追加しました');
  });
});

describe('プロジェクトの作成からメンバーの追加まで', () => {
  it('作成すると詳細へ移り、自分をメンバーに追加すると、ヘッダーのプロジェクトの一覧に出る', async () => {
    const projects: AdminProject[] = [];
    const members: ProjectMember[] = [];
    let me: MeResponse = ADMIN_ME;
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(me),
      'GET /api/admin/projects': () => Response.json(projects),
      'POST /api/admin/projects': (init) => {
        const body = JSON.parse(String(init?.body)) as Pick<
          AdminProject,
          'name' | 'description' | 'features'
        >;
        const created: AdminProject = {
          ...body,
          id: 5,
          is_archived: false,
          member_count: 0,
          created_at: NOW,
          updated_at: NOW,
        };
        projects.push(created);
        return Response.json(created, { status: 201 });
      },
      'GET /api/admin/projects/5': () =>
        Response.json({ ...projects[0], member_count: members.length }),
      'GET /api/admin/projects/5/members': () => Response.json(members),
      'GET /api/admin/users': () => Response.json([SELF_ADMIN_USER, ADMIN_USER]),
      'POST /api/admin/projects/5/members': (init) => {
        const { user_id } = JSON.parse(String(init?.body)) as { user_id: number };
        const target = [SELF_ADMIN_USER, ADMIN_USER].find((u) => u.id === user_id);
        if (!target) return Response.json({ detail: 'ユーザーが見つかりません' }, { status: 404 });
        const member: ProjectMember = {
          user_id: target.id,
          login_id: target.login_id,
          display_name: target.display_name,
          role: target.role,
          is_active: target.is_active,
          joined_at: NOW,
        };
        members.push(member);
        // 自分を追加したので、自分の情報の projects にも出る
        me = {
          ...ADMIN_ME,
          projects: [{ id: 5, name: projects[0].name, features: projects[0].features }],
        };
        return Response.json(member, { status: 201 });
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/projects');
    expect(await screen.findByText('プロジェクトがありません')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'プロジェクトがありません' })).toBeDisabled();

    // 作成する
    // 「プロジェクトがありません」はヘッダーにも出るので、画面を読み込み終えるのはボタンで待つ
    await user.click(await screen.findByRole('button', { name: 'プロジェクトを追加' }));
    const createDialog = screen.getByRole('dialog', { name: 'プロジェクトを追加' });
    await user.type(within(createDialog).getByLabelText('名称'), '新しいプロジェクト');
    await user.click(within(createDialog).getByRole('checkbox', { name: 'チャット' }));
    await user.click(within(createDialog).getByRole('button', { name: '追加する' }));

    // 詳細へ移る
    expect(
      await screen.findByRole('heading', { level: 1, name: 'プロジェクトの詳細' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('名称')).toHaveValue('新しいプロジェクト');
    expect(await screen.findByText('メンバーがいません')).toBeInTheDocument();
    const [[, createInit]] = callsTo(fetchMock, 'POST /api/admin/projects');
    expect(JSON.parse(String(createInit?.body))).toEqual({
      name: '新しいプロジェクト',
      description: '',
      features: {
        chat: true,
        image: false,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });

    // 自分をメンバーに追加する
    await user.click(screen.getByRole('button', { name: 'メンバーを追加' }));
    const addDialog = screen.getByRole('dialog', { name: 'メンバーを追加' });
    await user.selectOptions(await within(addDialog).findByLabelText('ユーザー'), '1');
    await user.click(within(addDialog).getByRole('button', { name: '追加する' }));

    const table = await screen.findByRole('table', { name: 'メンバー' });
    expect(await within(table).findByText('管理者さん')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // ヘッダーのプロジェクトの一覧に出る（自分の情報を取り直している）
    expect(await screen.findByRole('button', { name: 'プロジェクトを選択' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'プロジェクトを選択' }));
    expect(screen.getByRole('menuitemradio', { name: '新しいプロジェクト' })).toBeInTheDocument();
  });
});

describe('LLM の管理', () => {
  it('管理のメニューから LLM の一覧を開ける', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/llm-models': () => Response.json([LLM_GEMMA, LLM_QWEN]),
      'GET /api/admin/llm-imports': () => Response.json([]),
    });
    const user = userEvent.setup();

    renderApp('/admin');
    await user.click(await screen.findByRole('link', { name: 'LLM' }));

    const table = await screen.findByRole('table', { name: 'LLM の一覧' });
    expect(within(table).getByText('qwen2.5:0.5b')).toBeInTheDocument();
    expect(within(table).getByText('gemma3:270m')).toBeInTheDocument();
  });

  it('プロジェクトの詳細で、利用できる LLM を保存する', async () => {
    let allowed = [projectLlmModel('qwen2.5:0.5b')];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
      'GET /api/admin/projects/1/members': () => Response.json([]),
      'GET /api/admin/llm-models': () => Response.json([LLM_GEMMA, LLM_QWEN]),
      'GET /api/admin/projects/1/llm-models': () => Response.json(allowed),
      'PUT /api/admin/projects/1/llm-models': (init) => {
        const { names } = JSON.parse(String(init?.body)) as { names: string[] };
        allowed = names.map(projectLlmModel);
        return Response.json(allowed);
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/projects/1');
    const section = (await screen.findByRole('heading', { name: '利用できる LLM' })).closest(
      'section',
    )!;
    await user.click(await within(section).findByRole('checkbox', { name: 'gemma3:270m' }));
    await user.click(within(section).getByRole('button', { name: '保存する' }));

    expect(await within(section).findByText('保存しました')).toBeInTheDocument();
    const [[, init]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/llm-models');
    expect(JSON.parse(String(init?.body))).toEqual({ names: ['gemma3:270m', 'qwen2.5:0.5b'] });
    expect(within(section).getByRole('checkbox', { name: 'gemma3:270m' })).toBeChecked();
  });
});

describe('画像生成モデル・LoRA の管理', () => {
  it('管理のメニューから画像生成モデル・LoRA の一覧を開ける', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/image-models': () =>
        Response.json([{ name: 'v1-5.safetensors', project_count: 1 }]),
      'GET /api/admin/loras': () => Response.json([{ name: 'lcm.safetensors', project_count: 0 }]),
    });
    const user = userEvent.setup();

    renderApp('/admin');
    await user.click(await screen.findByRole('link', { name: '画像生成モデル' }));

    const models = await screen.findByRole('table', { name: '画像生成モデルの一覧' });
    expect(within(models).getByText('v1-5.safetensors')).toBeInTheDocument();
    const loras = await screen.findByRole('table', { name: 'LoRA の一覧' });
    expect(within(loras).getByText('lcm.safetensors')).toBeInTheDocument();
  });

  it('プロジェクトの詳細で、利用できる LoRA を保存する（画像生成モデルの許可は変えない）', async () => {
    let allowedLoras: { name: string; created_at: string }[] = [];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
      'GET /api/admin/projects/1/members': () => Response.json([]),
      'GET /api/admin/llm-models': () => Response.json([]),
      'GET /api/admin/projects/1/llm-models': () => Response.json([]),
      'GET /api/admin/knowledge-bases': () => Response.json([]),
      'GET /api/admin/projects/1/knowledge-bases': () => Response.json([]),
      'GET /api/admin/image-models': () =>
        Response.json([{ name: 'v1-5.safetensors', project_count: 1 }]),
      'GET /api/admin/projects/1/image-models': () =>
        Response.json([projectImageAllowance('v1-5.safetensors')]),
      'GET /api/admin/loras': () => Response.json([{ name: 'lcm.safetensors', project_count: 0 }]),
      'GET /api/admin/projects/1/loras': () => Response.json(allowedLoras),
      'PUT /api/admin/projects/1/loras': (init) => {
        const { names } = JSON.parse(String(init?.body)) as { names: string[] };
        allowedLoras = names.map(projectImageAllowance);
        return Response.json(allowedLoras);
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/projects/1');
    const models = (
      await screen.findByRole('heading', { name: '利用できる画像生成モデル' })
    ).closest('section')!;
    expect(await within(models).findByRole('checkbox', { name: 'v1-5.safetensors' })).toBeChecked();
    const section = screen.getByRole('heading', { name: '利用できる LoRA' }).closest('section')!;
    await user.click(await within(section).findByRole('checkbox', { name: 'lcm.safetensors' }));
    await user.click(within(section).getByRole('button', { name: '保存する' }));

    expect(await within(section).findByText('保存しました')).toBeInTheDocument();
    const [[, init]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/loras');
    expect(JSON.parse(String(init?.body))).toEqual({ names: ['lcm.safetensors'] });
    expect(within(section).getByRole('checkbox', { name: 'lcm.safetensors' })).toBeChecked();
    expect(callsTo(fetchMock, 'PUT /api/admin/projects/1/image-models')).toHaveLength(0);
  });
});
