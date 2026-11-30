import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ImageModelListView, {
  type ImageModelListViewProps,
  type ImageModelTableProps,
} from '../../../../src/pages/admin/image-models/ImageModelListView';

function table(props: Partial<ImageModelTableProps> = {}): ImageModelTableProps {
  return { status: null, rows: [], onReload: vi.fn(), ...props };
}

function renderView(props: Partial<ImageModelListViewProps> = {}) {
  const viewProps: ImageModelListViewProps = {
    imageModels: table({ rows: [{ name: 'v1-5.safetensors', projectCount: 2 }] }),
    loras: table({ rows: [{ name: 'lcm.safetensors', projectCount: 0 }] }),
    ...props,
  };
  render(
    <MemoryRouter>
      <ImageModelListView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

function cellTexts(element: HTMLElement, role: 'cell' | 'columnheader'): (string | null)[] {
  return within(element)
    .getAllByRole(role)
    .map((cell) => cell.textContent);
}

describe('ImageModelListView', () => {
  it('画像生成モデルと LoRA の表と、追加・削除の方法を表示する', () => {
    renderView();

    expect(screen.getByRole('heading', { level: 1, name: '画像生成モデル' })).toBeInTheDocument();
    expect(screen.getByText('data/comfyui/models/checkpoints')).toBeInTheDocument();
    expect(screen.getByText('data/comfyui/models/loras')).toBeInTheDocument();
    expect(screen.getByText('scripts/setup-models.ps1')).toBeInTheDocument();

    const models = screen.getByRole('table', { name: '画像生成モデルの一覧' });
    expect(cellTexts(models, 'columnheader')).toEqual(['名前', '許可しているプロジェクト']);
    expect(cellTexts(models, 'cell')).toEqual(['v1-5.safetensors', '2']);
    const loras = screen.getByRole('table', { name: 'LoRA の一覧' });
    expect(cellTexts(loras, 'cell')).toEqual(['lcm.safetensors', '0']);
  });

  it('ないときは、それぞれ「画像生成モデルがありません」「LoRA がありません」', () => {
    renderView({ imageModels: table(), loras: table() });

    expect(screen.getByText('画像生成モデルがありません')).toBeInTheDocument();
    expect(screen.getByText('LoRA がありません')).toBeInTheDocument();
  });

  it('エラーのときは、その表の場所にメッセージと「再読み込み」を出す', async () => {
    const props = renderView({
      loras: table({ status: { kind: 'error', message: 'ComfyUI に接続できません（503）' } }),
    });
    const user = userEvent.setup();

    expect(screen.getByRole('table', { name: '画像生成モデルの一覧' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'LoRA の一覧' })).not.toBeInTheDocument();
    const section = screen.getByRole('heading', { name: 'LoRA' }).closest('section')!;
    expect(within(section).getByText('ComfyUI に接続できません（503）')).toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: '再読み込み' }));
    expect(props.loras.onReload).toHaveBeenCalled();
    expect(props.imageModels.onReload).not.toHaveBeenCalled();
  });
});
