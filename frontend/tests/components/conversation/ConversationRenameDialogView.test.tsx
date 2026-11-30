import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ConversationRenameDialogView, {
  type ConversationRenameDialogViewProps,
} from '../../../src/components/conversation/ConversationRenameDialogView';

function renderView(overrides: Partial<ConversationRenameDialogViewProps> = {}) {
  const props: ConversationRenameDialogViewProps = {
    title: 'Docker',
    titleError: null,
    errorMessage: null,
    submitting: false,
    onTitleChange: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<ConversationRenameDialogView {...props} />);
  return props;
}

describe('ConversationRenameDialogView', () => {
  it('タイトルを入力して「保存する」・「キャンセル」で props の関数を呼ぶ', async () => {
    const user = userEvent.setup();
    const props = renderView();

    expect(screen.getByRole('dialog', { name: '名前を変更' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('タイトル'), '!');
    expect(props.onTitleChange).toHaveBeenCalledWith('Docker!');
    await user.click(screen.getByRole('button', { name: '保存する' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it('エラーと、送信中の表示', () => {
    renderView({
      titleError: 'タイトルを入力してください',
      errorMessage: '会話が見つかりません',
      submitting: true,
    });

    expect(screen.getByLabelText('タイトル')).toHaveAccessibleDescription(
      'タイトルを入力してください',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('会話が見つかりません');
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
  });
});
