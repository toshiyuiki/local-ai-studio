import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useImageUploadDialogPresenter } from '../../../../src/pages/admin/image-libraries/useImageUploadDialogPresenter';
import { createLibraryImage } from '../../../../src/services/admin/imageLibrariesApi';
import { libraryImage } from '../../../helpers/adminFixtures';

vi.mock('../../../../src/services/admin/imageLibrariesApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/services/admin/imageLibrariesApi')>()),
  createLibraryImage: vi.fn(),
}));

/** 画像のファイルを作る（中身は [1, 2, 3]。base64 で AQID） */
function imageFile(name: string): File {
  return new File([new Uint8Array([1, 2, 3])], name);
}

/** 大きさだけを決めたファイル */
function largeFile(name: string, size: number): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function renderPresenter() {
  const options = {
    libraryId: 1,
    onClose: vi.fn(),
    onUploaded: vi.fn(),
    onFinished: vi.fn(),
  };
  const { result, unmount } = renderHook(() => useImageUploadDialogPresenter(options));
  return { result, unmount, ...options };
}

/** 取り直しの間隔を測る時計（performance.now）。テストの速さに左右されないように止めておき、advance で進める */
let clock = 0;

describe('useImageUploadDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createLibraryImage).mockImplementation(async (_, body) =>
      libraryImage({ name: body.name, status: 'pending' }),
    );
    clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('登録中も、前に取り直してから 3 秒たって登録できた 1 枚で取り直す', async () => {
    // 1 枚を送るのに 1 秒かかる（1・2・3・4・5 秒目に登録できる）
    vi.mocked(createLibraryImage).mockImplementation(async (_, body) => {
      clock += 1000;
      return libraryImage({ name: body.name, status: 'pending' });
    });
    const { result, onUploaded } = renderPresenter();
    const refreshedAt: number[] = [];
    onUploaded.mockImplementation(() => refreshedAt.push(clock));
    act(() =>
      result.current.viewProps.onFilesSelected(
        Array.from({ length: 5 }, (_, i) => imageFile(`${i}.png`)),
      ),
    );

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    // 1 秒目（最初の 1 枚）、4 秒目（3 秒たった）、送り終えたとき（5 秒目の分）
    expect(refreshedAt).toEqual([1000, 4000, 5000]);
  });

  it('選んだファイルの一覧（名前・大きさ・確認の結果）を渡す', () => {
    const { result } = renderPresenter();
    expect(result.current.viewProps.accept).toBe('.jpg,.jpeg,.png,.webp');
    expect(result.current.viewProps.canSubmit).toBe(false);

    act(() =>
      result.current.viewProps.onFilesSelected([
        imageFile('a.png'),
        imageFile('b.gif'),
        largeFile('c.jpg', 10 * 1024 * 1024 + 1),
      ]),
    );

    expect(result.current.viewProps.files).toEqual([
      { key: 0, name: 'a.png', size: '1KB', problem: null },
      { key: 1, name: 'b.gif', size: '1KB', problem: 'JPEG・PNG・WebP の画像だけ登録できます' },
      { key: 2, name: 'c.jpg', size: '10,240KB', problem: '10MB を超えています' },
    ]);
    expect(result.current.viewProps.canSubmit).toBe(true);
  });

  it('確認に通るファイルがなければ、登録できない', () => {
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onFilesSelected([imageFile('a.gif')]));
    expect(result.current.viewProps.canSubmit).toBe(false);
  });

  it('201 枚以上選んだら「一度に選べるのは 200 枚までです」と出し、送らない', () => {
    const { result } = renderPresenter();
    const files = Array.from({ length: 201 }, (_, i) => imageFile(`${i}.png`));

    act(() => result.current.viewProps.onFilesSelected(files));

    expect(result.current.viewProps.tooManyMessage).toBe('一度に選べるのは 200 枚までです');
    expect(result.current.viewProps.files).toEqual([]);
    expect(result.current.viewProps.canSubmit).toBe(false);

    // 選び直せば消える
    act(() => result.current.viewProps.onFilesSelected([imageFile('a.png')]));
    expect(result.current.viewProps.tooManyMessage).toBeNull();
  });

  it('確認に通ったファイルだけを、base64 にして1枚ずつ順に送り、失敗がなければ閉じる', async () => {
    const { result, onUploaded, onFinished } = renderPresenter();
    act(() =>
      result.current.viewProps.onFilesSelected([
        imageFile('a.png'),
        imageFile('b.gif'),
        imageFile('c.webp'),
      ]),
    );

    act(() => result.current.viewProps.onSubmit());
    expect(result.current.viewProps.uploading).toBe(true);

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(2);
    expect(createLibraryImage).toHaveBeenNthCalledWith(1, 1, { name: 'a.png', data: 'AQID' });
    expect(createLibraryImage).toHaveBeenNthCalledWith(2, 1, { name: 'c.webp', data: 'AQID' });
    expect(onUploaded).toHaveBeenCalledTimes(2);
    expect(onFinished).toHaveBeenCalledWith(2);
    expect(result.current.viewProps.progress).toBe('2 / 2 枚を送信しました');
  });

  it('失敗しても残りを続けて送り、最後に失敗したファイルと API のメッセージを出す（閉じない）', async () => {
    vi.mocked(createLibraryImage).mockImplementation(async (_, body) => {
      if (body.name === 'dup.png') {
        throw new ApiError(409, 'x', { detail: '同じ名前の画像がすでにあります' });
      }
      return libraryImage({ name: body.name, status: 'pending' });
    });
    const { result, onUploaded, onFinished } = renderPresenter();
    act(() =>
      result.current.viewProps.onFilesSelected([
        imageFile('a.png'),
        imageFile('dup.png'),
        imageFile('c.png'),
      ]),
    );

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(3);
    expect(onUploaded).toHaveBeenCalledTimes(2);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.viewProps.progress).toBe('3 / 3 枚を送信しました');
    expect(result.current.viewProps.failures).toEqual([
      { key: 1, text: 'dup.png：同じ名前の画像がすでにあります' },
    ]);
  });

  it('送り終えたら登録できたファイルを一覧から外し、もう一度の「登録する」では残りだけを送る', async () => {
    vi.mocked(createLibraryImage).mockImplementation(async (_, body) => {
      if (body.name === 'bad.png') {
        throw new ApiError(400, 'x', { detail: '登録できるのは JPEG・PNG・WebP の画像だけです' });
      }
      return libraryImage({ name: body.name, status: 'pending' });
    });
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onFilesSelected([imageFile('a.png'), imageFile('bad.png')]));

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));

    expect(result.current.viewProps.files.map((file) => file.name)).toEqual(['bad.png']);
    expect(result.current.viewProps.canSubmit).toBe(true);

    vi.mocked(createLibraryImage).mockClear();
    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));

    expect(createLibraryImage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createLibraryImage).mock.calls[0][1].name).toBe('bad.png');
  });

  it('3 秒の間に続けて登録できた分は取り直しを間引き、送り終えたとき（閉じる前）にもう 1 回取り直す', async () => {
    const { result, onUploaded, onFinished } = renderPresenter();
    const calls: string[] = [];
    onUploaded.mockImplementation(() => calls.push('onUploaded'));
    onFinished.mockImplementation(() => calls.push('onFinished'));
    act(() =>
      result.current.viewProps.onFilesSelected(
        Array.from({ length: 5 }, (_, i) => imageFile(`${i}.png`)),
      ),
    );

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(5);
    // 最初の 1 枚ですぐに 1 回、残りの 4 枚の分は送り終えたときにまとめて 1 回
    expect(calls).toEqual(['onUploaded', 'onUploaded', 'onFinished']);
  });

  it('中止したときも、間引いた分を取り直す', async () => {
    let finishSecond: () => void = () => {};
    vi.mocked(createLibraryImage)
      .mockImplementationOnce(async (_, body) => libraryImage({ name: body.name }))
      .mockImplementationOnce(
        (_, body) =>
          new Promise((resolve) => {
            finishSecond = () => resolve(libraryImage({ name: body.name, status: 'pending' }));
          }),
      );
    const { result, onUploaded } = renderPresenter();
    act(() =>
      result.current.viewProps.onFilesSelected([
        imageFile('a.png'),
        imageFile('b.png'),
        imageFile('c.png'),
      ]),
    );

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(createLibraryImage).toHaveBeenCalledTimes(2));
    expect(onUploaded).toHaveBeenCalledTimes(1);
    act(() => result.current.viewProps.onStop());
    await act(async () => finishSecond());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(2);
    expect(onUploaded).toHaveBeenCalledTimes(2);
  });

  it('中止したら、送っている1枚が終わったところで止める', async () => {
    let finishFirst: () => void = () => {};
    vi.mocked(createLibraryImage).mockImplementationOnce(
      (_, body) =>
        new Promise((resolve) => {
          finishFirst = () => resolve(libraryImage({ name: body.name, status: 'pending' }));
        }),
    );
    const { result, onFinished, onClose } = renderPresenter();
    act(() => result.current.viewProps.onFilesSelected([imageFile('a.png'), imageFile('b.png')]));

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(createLibraryImage).toHaveBeenCalledTimes(1));
    // 送っている間は閉じない
    act(() => result.current.viewProps.onCancel());
    expect(onClose).not.toHaveBeenCalled();

    act(() => result.current.viewProps.onStop());
    expect(result.current.viewProps.stopping).toBe(true);
    await act(async () => finishFirst());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(1);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.viewProps.progress).toBe('1 / 2 枚を送信しました');
    expect(result.current.viewProps.abortedMessage).toBe(
      '中止しました。送っていない画像は登録されていません',
    );

    // 送り終えたら閉じられる
    act(() => result.current.viewProps.onCancel());
    expect(onClose).toHaveBeenCalled();
  });

  it('送っている間に選んだファイル・もう一度の「登録する」は受け付けない', async () => {
    let finishFirst: () => void = () => {};
    vi.mocked(createLibraryImage).mockImplementationOnce(
      (_, body) =>
        new Promise((resolve) => {
          finishFirst = () => resolve(libraryImage({ name: body.name, status: 'pending' }));
        }),
    );
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onFilesSelected([imageFile('a.png')]));

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(createLibraryImage).toHaveBeenCalledTimes(1));
    act(() => result.current.viewProps.onFilesSelected([imageFile('x.png')]));
    act(() => result.current.viewProps.onSubmit());
    await act(async () => finishFirst());

    await waitFor(() => expect(result.current.viewProps.uploading).toBe(false));
    expect(createLibraryImage).toHaveBeenCalledTimes(1);
    // 送っている間に選んだ x.png は受け付けず、登録できた a.png は一覧から外れる
    expect(result.current.viewProps.files.map((file) => file.name)).toEqual([]);
  });
});
