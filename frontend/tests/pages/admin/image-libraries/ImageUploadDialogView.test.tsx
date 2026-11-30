import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ImageUploadDialogView, {
  type ImageUploadDialogViewProps,
} from '../../../../src/pages/admin/image-libraries/ImageUploadDialogView';

function renderView(props: Partial<ImageUploadDialogViewProps> = {}) {
  const viewProps: ImageUploadDialogViewProps = {
    accept: '.jpg,.jpeg,.png,.webp',
    files: [],
    tooManyMessage: null,
    progress: null,
    abortedMessage: null,
    failures: [],
    uploading: false,
    stopping: false,
    canSubmit: false,
    onFilesSelected: vi.fn(),
    onSubmit: vi.fn(),
    onStop: vi.fn(),
    onCancel: vi.fn(),
    ...props,
  };
  render(<ImageUploadDialogView {...viewProps} />);
  return viewProps;
}

describe('ImageUploadDialogView', () => {
  it('ファイルを選ぶ欄（複数・JPEG・PNG・WebP）で選んだファイルを渡す', async () => {
    const user = userEvent.setup();
    const props = renderView();

    const input = screen.getByLabelText(/登録する画像/);
    expect(input).toHaveAttribute('accept', '.jpg,.jpeg,.png,.webp');
    expect(input).toHaveAttribute('multiple');
    const files = [new File(['a'], 'a.png'), new File(['b'], 'b.jpg')];
    await user.upload(input, files);

    expect(props.onFilesSelected).toHaveBeenCalledWith(files);
  });

  it('ドラッグ＆ドロップの領域に落としたファイルを渡す', () => {
    const props = renderView();
    const file = new File(['a'], 'a.webp');

    fireEvent.drop(screen.getByTestId('image-drop-zone'), { dataTransfer: { files: [file] } });

    expect(props.onFilesSelected).toHaveBeenCalledWith([file]);
  });

  it('選んだファイルの一覧に、名前・大きさ・確認の結果を出す', () => {
    renderView({
      files: [
        { key: 0, name: 'a.png', size: '512KB', problem: null },
        { key: 1, name: 'b.gif', size: '1KB', problem: 'JPEG・PNG・WebP の画像だけ登録できます' },
      ],
      canSubmit: true,
    });

    const items = within(screen.getByRole('list', { name: '選んだ画像' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('a.png');
    expect(items[0]).toHaveTextContent('512KB');
    expect(items[1]).toHaveTextContent('JPEG・PNG・WebP の画像だけ登録できます');
    expect(screen.getByRole('button', { name: '登録する' })).toBeEnabled();
  });

  it('「登録する」「閉じる」で渡した関数を呼ぶ', async () => {
    const user = userEvent.setup();
    const props = renderView({ canSubmit: true });

    await user.click(screen.getByRole('button', { name: '登録する' }));
    await user.click(screen.getByRole('button', { name: '閉じる' }));

    expect(props.onSubmit).toHaveBeenCalled();
    expect(props.onCancel).toHaveBeenCalled();
  });

  it('選んだ数が多すぎるときの文言を出し、登録できない', () => {
    renderView({ tooManyMessage: '一度に選べるのは 200 枚までです' });
    expect(screen.getByText('一度に選べるのは 200 枚までです')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登録する' })).toBeDisabled();
  });

  it('送っている間は、進み具合と「中止」だけを出し、ファイルを選べない', async () => {
    const user = userEvent.setup();
    const props = renderView({ uploading: true, progress: '12 / 30 枚を送信しました' });

    expect(screen.getByRole('status')).toHaveTextContent('12 / 30 枚を送信しました');
    expect(screen.getByLabelText(/登録する画像/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: '登録する' })).toBeNull();
    expect(screen.queryByRole('button', { name: '閉じる' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '中止' }));

    expect(props.onStop).toHaveBeenCalled();
  });

  it('中止を押したあとは「中止しています…」で押せない', () => {
    renderView({ uploading: true, stopping: true, progress: '1 / 3 枚を送信しました' });
    expect(screen.getByRole('button', { name: '中止しています…' })).toBeDisabled();
  });

  it('送り終えたら、中止したことと、失敗したファイルと API のメッセージを出す', () => {
    renderView({
      progress: '3 / 30 枚を送信しました',
      abortedMessage: '中止しました。送っていない画像は登録されていません',
      failures: [{ key: 1, text: 'dup.png：同じ名前の画像がすでにあります' }],
    });

    expect(
      screen.getByText('中止しました。送っていない画像は登録されていません'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: '登録できなかった画像' })).getByText(
        'dup.png：同じ名前の画像がすでにあります',
      ),
    ).toBeInTheDocument();
  });
});
