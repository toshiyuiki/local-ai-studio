import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import NameDescriptionSectionView, {
  type NameDescriptionSectionViewProps,
} from '../../../src/pages/admin/NameDescriptionSectionView';

function props(
  overrides: Partial<NameDescriptionSectionViewProps> = {},
): NameDescriptionSectionViewProps {
  return {
    headingId: 'test-basic-heading',
    name: '社内規程',
    description: '説明',
    fieldErrors: {},
    canSave: true,
    saving: false,
    message: null,
    onNameChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
}

describe('NameDescriptionSectionView', () => {
  it('見出し「基本の情報」を区画の読み上げ名にし、名称・説明を出す', () => {
    render(<NameDescriptionSectionView {...props()} />);

    expect(screen.getByRole('region', { name: '基本の情報' })).toHaveClass('admin-section');
    expect(screen.getByRole('heading', { name: '基本の情報' })).toHaveAttribute(
      'id',
      'test-basic-heading',
    );
    expect(screen.getByLabelText('名称')).toHaveValue('社内規程');
    expect(screen.getByLabelText('説明')).toHaveValue('説明');
  });

  it('入力と「保存する」で props の関数が呼ばれる', async () => {
    const onNameChange = vi.fn();
    const onDescriptionChange = vi.fn();
    const onSave = vi.fn();
    render(
      <NameDescriptionSectionView
        {...props({ name: '', description: '', onNameChange, onDescriptionChange, onSave })}
      />,
    );
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('名称'), 'a');
    await user.type(screen.getByLabelText('説明'), 'b');
    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(onNameChange).toHaveBeenCalledWith('a');
    expect(onDescriptionChange).toHaveBeenCalledWith('b');
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('送信中は「保存中…」で押せず、入力のエラーとメッセージを出す', () => {
    render(
      <NameDescriptionSectionView
        {...props({
          canSave: false,
          saving: true,
          fieldErrors: { name: '名称を入力してください' },
          message: { kind: 'error', text: '保存できませんでした' },
        })}
      />,
    );

    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
    expect(screen.getByText('名称を入力してください')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
  });
});
