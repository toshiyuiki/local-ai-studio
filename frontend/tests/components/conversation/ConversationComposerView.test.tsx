import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ConversationComposerView, {
  type ConversationComposerViewProps,
} from '../../../src/components/conversation/ConversationComposerView';
import { iconNames } from '../../helpers/icons';

function renderView(overrides: Partial<ConversationComposerViewProps> = {}) {
  const props: ConversationComposerViewProps = {
    models: ['gemma3:270m', 'qwen2.5:0.5b'],
    model: 'qwen2.5:0.5b',
    input: 'こんにちは',
    inputError: null,
    sendError: null,
    canSend: true,
    generating: false,
    onModelChange: vi.fn(),
    onInputChange: vi.fn(),
    onSubmit: vi.fn(),
    onStop: vi.fn(),
    ...overrides,
  };
  render(<ConversationComposerView {...props} />);
  return props;
}

describe('ConversationComposerView', () => {
  it('入力欄の下の行に、モデルの選択欄・「Ctrl Enter で送信」・送信を並べ、ラベルは読み上げにだけ残す（17_screen_layout.md の「11.」）', () => {
    renderView({
      knowledgeBase: {
        options: [{ value: '3', label: '社内規程' }],
        value: '3',
        onChange: vi.fn(),
      },
    });

    const textarea = screen.getByLabelText('メッセージ');
    expect(textarea).toHaveAttribute('placeholder', 'メッセージを入力');
    const toolbar = textarea
      .closest('form')
      ?.querySelector('.chat-composer__toolbar') as HTMLElement;
    // 入力欄のあとに下の行。ナレッジ・モデルの選択欄はアイコン付きで下の行に入る
    expect(
      textarea.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(toolbar).toContainElement(screen.getByLabelText('ナレッジ'));
    expect(toolbar).toContainElement(screen.getByLabelText('モデル'));
    expect(iconNames(toolbar)).toEqual(['menu_book', 'smart_toy', 'arrow_upward']);
    expect(toolbar).toHaveTextContent('CtrlEnterで送信（Mac は ⌘）');
    expect(toolbar).toContainElement(screen.getByRole('button', { name: '送信' }));
    for (const label of ['メッセージ', 'モデル', 'ナレッジ']) {
      expect(screen.getByText(label)).toHaveClass('visually-hidden');
    }
  });

  it('モデルの選択欄・入力欄・送信を表示し、操作で props の関数を呼ぶ', async () => {
    const user = userEvent.setup();
    const props = renderView();

    expect(screen.getByLabelText('モデル')).toHaveValue('qwen2.5:0.5b');
    expect(screen.getByLabelText('メッセージ')).toHaveValue('こんにちは');

    await user.selectOptions(screen.getByLabelText('モデル'), 'gemma3:270m');
    expect(props.onModelChange).toHaveBeenCalledWith('gemma3:270m');

    await user.type(screen.getByLabelText('メッセージ'), '!');
    expect(props.onInputChange).toHaveBeenCalledWith('こんにちは!');

    await user.click(screen.getByRole('button', { name: '送信' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+Enter・⌘+Enter で送信し、Enter だけでは送信しない', () => {
    const props = renderView();
    const textarea = screen.getByLabelText('メッセージ');

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(props.onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });
    expect(props.onSubmit).toHaveBeenCalledTimes(2);
  });

  it('日本語の入力の確定中（isComposing）は、Ctrl+Enter でも送信しない', () => {
    const props = renderView();

    fireEvent.keyDown(screen.getByLabelText('メッセージ'), {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
    });

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('送れないときは、送信を押せず、Ctrl+Enter でも送信しない', () => {
    const props = renderView({ canSend: false });

    expect(screen.getByRole('button', { name: '送信' })).toBeDisabled();
    fireEvent.keyDown(screen.getByLabelText('メッセージ'), { key: 'Enter', ctrlKey: true });
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('作成中は、送信の代わりに停止を出す', async () => {
    const user = userEvent.setup();
    const props = renderView({ generating: true, canSend: false });

    expect(screen.queryByRole('button', { name: '送信' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '停止' }));
    expect(props.onStop).toHaveBeenCalledTimes(1);
  });

  it('入力欄のエラーと、送信のエラーを表示する', () => {
    renderView({
      inputError: '10000 文字以内で入力してください',
      sendError: '送信できませんでした（500）',
    });

    expect(screen.getByLabelText('メッセージ')).toHaveAccessibleDescription(
      '10000 文字以内で入力してください',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('送信できませんでした（500）');
  });

  it('ナレッジの選択欄（RAG の新しい会話）を出し、選ぶと onChange を呼ぶ', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderView({
      knowledgeBase: {
        options: [
          { value: '3', label: '社内規程' },
          { value: '1', label: '製品マニュアル' },
        ],
        value: '3',
        onChange,
      },
    });

    expect(screen.getByLabelText('ナレッジ')).toHaveValue('3');
    await user.selectOptions(screen.getByLabelText('ナレッジ'), '1');
    expect(onChange).toHaveBeenCalledWith('1');
  });

  it('ナレッジの選択欄は、指定しなければ出さない（チャット）', () => {
    renderView();
    expect(screen.queryByLabelText('ナレッジ')).not.toBeInTheDocument();
  });
});
