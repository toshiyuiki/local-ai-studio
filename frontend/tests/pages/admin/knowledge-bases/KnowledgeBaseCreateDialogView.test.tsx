import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeBaseCreateDialogView, {
  type KnowledgeBaseCreateDialogViewProps,
} from '../../../../src/pages/admin/knowledge-bases/KnowledgeBaseCreateDialogView';

function renderView(props: Partial<KnowledgeBaseCreateDialogViewProps> = {}) {
  const viewProps: KnowledgeBaseCreateDialogViewProps = {
    name: '',
    description: '',
    fieldErrors: {},
    errorMessage: null,
    submitting: false,
    onNameChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...props,
  };
  render(<KnowledgeBaseCreateDialogView {...viewProps} />);
  return viewProps;
}

describe('KnowledgeBaseCreateDialogView', () => {
  it('名称・説明（複数行）の入力欄を出し、入力・送信・キャンセルで props の関数を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    expect(screen.getByRole('dialog', { name: 'ナレッジを追加' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('名称'), 'a');
    await user.type(screen.getByLabelText('説明'), 'b');
    await user.click(screen.getByRole('button', { name: '追加する' }));
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(screen.getByLabelText('説明').tagName).toBe('TEXTAREA');
    expect(props.onNameChange).toHaveBeenCalledWith('a');
    expect(props.onDescriptionChange).toHaveBeenCalledWith('b');
    expect(props.onSubmit).toHaveBeenCalled();
    expect(props.onCancel).toHaveBeenCalled();
  });

  it('入力欄のエラーと、サーバーのエラーを出す', () => {
    renderView({
      fieldErrors: { name: '名称を入力してください' },
      errorMessage: 'このナレッジ名はすでに使われています',
    });

    expect(screen.getByText('名称を入力してください')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('このナレッジ名はすでに使われています');
  });

  it('送信中はボタンを押せない', () => {
    renderView({ submitting: true });
    expect(screen.getByRole('button', { name: '追加中…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
  });
});
