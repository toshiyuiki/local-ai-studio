import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectImageAllowanceSectionView, {
  type ProjectImageAllowanceSectionViewProps,
} from '../../../../src/pages/admin/projects/ProjectImageAllowanceSectionView';
import { IMAGE_ALLOWANCE_TEXTS } from '../../../../src/pages/admin/projects/projectImageAllowances';

function renderView(props: Partial<ProjectImageAllowanceSectionViewProps> = {}) {
  const viewProps: ProjectImageAllowanceSectionViewProps = {
    texts: IMAGE_ALLOWANCE_TEXTS.imageModels,
    status: null,
    notices: [],
    items: [
      { name: 'a.safetensors', label: 'a.safetensors', checked: false },
      { name: 'old.safetensors', label: 'old.safetensors（ComfyUI にありません）', checked: true },
    ],
    canSave: false,
    saving: false,
    message: null,
    onReload: vi.fn(),
    onChange: vi.fn(),
    onSave: vi.fn(),
    ...props,
  };
  render(
    <MemoryRouter>
      <ProjectImageAllowanceSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ProjectImageAllowanceSectionView', () => {
  it('チェックボックスで並べ、押すと onChange を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    expect(screen.getByRole('heading', { name: '利用できる画像生成モデル' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '許可する画像生成モデル' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'a.safetensors' })).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'old.safetensors（ComfyUI にありません）' }),
    ).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'a.safetensors' }));

    expect(props.onChange).toHaveBeenCalledWith('a.safetensors', true);
  });

  it('LoRA の文言で表示できる', () => {
    renderView({ texts: IMAGE_ALLOWANCE_TEXTS.loras, items: [] });

    expect(screen.getByRole('heading', { name: '利用できる LoRA' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '許可する LoRA' })).toBeInTheDocument();
    expect(screen.getByText('LoRA がありません')).toBeInTheDocument();
  });

  it('保存できるときだけ「保存する」を押せる', async () => {
    const props = renderView({ canSave: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.onSave).toHaveBeenCalled();
  });

  it('保存できないときは「保存する」を押せない', () => {
    renderView();
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });

  it('注意とメッセージを出す', () => {
    renderView({
      notices: ['ComfyUI に接続できません。許可を外すことだけができます'],
      message: { kind: 'success', text: '保存しました' },
    });

    expect(
      screen.getByText('ComfyUI に接続できません。許可を外すことだけができます'),
    ).toBeInTheDocument();
    expect(screen.getByText('保存しました')).toBeInTheDocument();
  });

  it('ないときは「画像生成モデルがありません」', () => {
    renderView({ items: [] });
    expect(screen.getByText('画像生成モデルがありません')).toBeInTheDocument();
  });

  it('取得中は「読み込み中…」を出し、チェックボックスを出さない', () => {
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
