import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AdminLlmModel, LlmImportFile } from '../src/services/admin/types';
import { LLM_QWEN } from './helpers/adminFixtures';
import { ADMIN_ME, callsTo, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：LLM のファイルからの取り込みと削除（12_screen_chat.md の「8.」）

const FILE: LlmImportFile = {
  file_name: 'SmolLM2-360M-Instruct-Q4_K_M.gguf',
  size: 270590880,
  modified_at: '2026-12-07T15:18:00Z',
};

const IMPORTED: AdminLlmModel = {
  ...LLM_QWEN,
  name: 'smollm2-360m-instruct-q4_k_m:latest',
  project_count: 0,
};

describe('LLM のファイルからの取り込み', () => {
  it('ファイルを選び、案のモデル名で取り込むと、一覧に出てお知らせを出す', async () => {
    let models: AdminLlmModel[] = [LLM_QWEN];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/llm-models': () => Response.json(models),
      'GET /api/admin/llm-imports': () => Response.json([FILE]),
      'POST /api/admin/llm-imports': () => {
        models = [IMPORTED, LLM_QWEN];
        return Response.json(IMPORTED, { status: 201 });
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/llm-models');
    const files = await screen.findByRole('table', { name: '取り込めるファイルの一覧' });
    expect(within(files).getByText(FILE.file_name)).toBeInTheDocument();
    expect(within(files).getByText('258.1 MB')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: `${FILE.file_name}を取り込む` }));
    const dialog = screen.getByRole('dialog', { name: 'LLM の取り込み' });
    expect(within(dialog).getByLabelText('モデル名')).toHaveValue('smollm2-360m-instruct-q4_k_m');
    await user.click(within(dialog).getByRole('button', { name: '取り込む' }));

    expect(
      await screen.findByText(
        '「smollm2-360m-instruct-q4_k_m:latest」を取り込みました。プロジェクトの詳細の「利用できる LLM」で許可すると、メンバーが使えます。',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'LLM の一覧' });
    expect(
      await within(table).findByText('smollm2-360m-instruct-q4_k_m:latest'),
    ).toBeInTheDocument();
    const [[, init]] = callsTo(fetchMock, 'POST /api/admin/llm-imports');
    expect(JSON.parse(String(init?.body))).toEqual({
      file_name: FILE.file_name,
      model_name: 'smollm2-360m-instruct-q4_k_m',
    });
  });

  it('ファイルがないときは、置き場所の案内を出す。「再読み込み」で取り直す', async () => {
    let files: LlmImportFile[] = [];
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/llm-models': () => Response.json([LLM_QWEN]),
      'GET /api/admin/llm-imports': () => Response.json(files),
    });
    const user = userEvent.setup();

    renderApp('/admin/llm-models');

    expect(
      await screen.findByText(
        '取り込めるファイルがありません。data\\llm-import に .gguf のファイルを置いて、「再読み込み」を押してください。',
      ),
    ).toBeInTheDocument();
    files = [FILE];
    const section = screen.getByRole('region', { name: 'ファイルから取り込む' });
    await user.click(within(section).getByRole('button', { name: '再読み込み' }));

    expect(await within(section).findByText(FILE.file_name)).toBeInTheDocument();
  });
});

describe('LLM の削除', () => {
  it('確認のダイアログで「削除する」を押すと、削除してお知らせを出す', async () => {
    let models: AdminLlmModel[] = [LLM_QWEN];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/llm-models': () => Response.json(models),
      'GET /api/admin/llm-imports': () => Response.json([]),
      'DELETE /api/admin/llm-models/qwen2.5%3A0.5b': () => {
        models = [];
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/llm-models');
    await user.click(await screen.findByRole('button', { name: 'qwen2.5:0.5bを削除' }));
    const dialog = screen.getByRole('dialog', { name: 'LLM の削除' });
    expect(dialog).toHaveTextContent('2 個のプロジェクトで許可しています');
    await user.click(within(dialog).getByRole('button', { name: '削除する' }));

    expect(await screen.findByText('「qwen2.5:0.5b」を削除しました')).toBeInTheDocument();
    expect(await screen.findByText('LLM がありません')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'DELETE /api/admin/llm-models/qwen2.5%3A0.5b')).toHaveLength(1);
  });
});
