import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ProjectCreateDialogView, {
  type ProjectCreateDialogViewProps,
} from '../../../../src/pages/admin/projects/ProjectCreateDialogView';

function renderView(overrides: Partial<ProjectCreateDialogViewProps> = {}) {
  const props: ProjectCreateDialogViewProps = {
    name: '',
    description: '',
    features: [
      { key: 'chat', label: 'チャット', checked: false },
      { key: 'image', label: '画像生成', checked: false },
      { key: 'rag', label: 'RAG', checked: false },
    ],
    fieldErrors: {},
    errorMessage: null,
    submitting: false,
    onNameChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onFeatureChange: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<ProjectCreateDialogView {...props} />);
  return { props, user: userEvent.setup() };
}

describe('ProjectCreateDialogView', () => {
  it('名称・説明（複数行）・有効な機能を表示し、名称に移る', () => {
    renderView();

    expect(screen.getByRole('dialog', { name: 'プロジェクトを追加' })).toBeInTheDocument();
    expect(screen.getByLabelText('名称')).toHaveFocus();
    expect(screen.getByLabelText('説明').tagName).toBe('TEXTAREA');
    expect(screen.getByRole('group', { name: '有効な機能' })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('name'))).toEqual([
      'feature_chat',
      'feature_image',
      'feature_rag',
    ]);
  });

  it('入力・チェック・送信で props の関数が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.type(screen.getByLabelText('名称'), 'a');
    await user.type(screen.getByLabelText('説明'), 'b');
    await user.click(screen.getByRole('checkbox', { name: '画像生成' }));
    await user.click(screen.getByRole('button', { name: '追加する' }));

    expect(props.onNameChange).toHaveBeenCalledWith('a');
    expect(props.onDescriptionChange).toHaveBeenCalledWith('b');
    expect(props.onFeatureChange).toHaveBeenCalledWith('image', true);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('入力欄のエラーと、サーバーのエラーを表示する', () => {
    renderView({
      fieldErrors: { name: '名称を入力してください' },
      errorMessage: 'このプロジェクト名はすでに使われています',
    });

    expect(screen.getByLabelText('名称')).toHaveAccessibleDescription('名称を入力してください');
    expect(screen.getByRole('alert')).toHaveTextContent('このプロジェクト名はすでに使われています');
  });
});
