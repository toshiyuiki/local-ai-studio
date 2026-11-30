import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  checkUploadFile,
  createThrottledRefresh,
  IMAGE_UPLOAD_MESSAGES,
  isTooManyFiles,
  MAX_IMAGES_PER_UPLOAD,
  sendableCandidates,
  toUploadCandidates,
  uploadErrorMessage,
  uploadFailureText,
  uploadProgressText,
  uploadSequentially,
  UPLOAD_REFRESH_INTERVAL_MS,
  type UploadCandidate,
} from '../../../src/services/admin/imageUpload';
import { FileReadError, IMAGE_MAX_BYTES } from '../../../src/services/images/imageFile';

/** 大きさを決めたファイルを作る（中身は作らない） */
function fakeFile(name: string, size = 100): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

/** 409 の ApiError */
function conflict(detail: string): ApiError {
  return new ApiError(409, 'API エラー（409）', { detail });
}

describe('admin/imageUpload', () => {
  describe('送る前の確認', () => {
    it('拡張子・ファイル名の長さ・大きさを確かめ、理由の文言を返す', () => {
      expect(checkUploadFile({ name: 'a.png', size: 1 })).toBeNull();
      expect(checkUploadFile({ name: 'a.gif', size: 1 })).toBe(
        'JPEG・PNG・WebP の画像だけ登録できます',
      );
      expect(checkUploadFile({ name: 'a.jpg', size: IMAGE_MAX_BYTES + 1 })).toBe(
        '10MB を超えています',
      );
      expect(checkUploadFile({ name: `${'a'.repeat(197)}.png`, size: 1 })).toBe(
        'ファイル名は 200 文字以内にしてください',
      );
      expect(checkUploadFile({ name: `${'a'.repeat(196)}.png`, size: 1 })).toBeNull();
    });

    it('選んだ順に番号を付け、確認に通らないファイルには理由を残す', () => {
      const candidates = toUploadCandidates([fakeFile('a.png', 10), fakeFile('b.gif', 20)]);
      expect(
        candidates.map(({ key, name, byteSize, problem }) => [key, name, byteSize, problem]),
      ).toEqual([
        [0, 'a.png', 10, null],
        [1, 'b.gif', 20, IMAGE_UPLOAD_MESSAGES.extension],
      ]);
      expect(sendableCandidates(candidates).map((c) => c.name)).toEqual(['a.png']);
    });

    it('一度に選べるのは 200 枚まで', () => {
      expect(MAX_IMAGES_PER_UPLOAD).toBe(200);
      expect(isTooManyFiles(new Array(200).fill(0))).toBe(false);
      expect(isTooManyFiles(new Array(201).fill(0))).toBe(true);
      expect(IMAGE_UPLOAD_MESSAGES.tooMany).toBe('一度に選べるのは 200 枚までです');
    });
  });

  describe('文言', () => {
    it('送れなかった理由：API のメッセージ、ファイルを読めない、通信のエラー', () => {
      expect(uploadErrorMessage(conflict('同じ名前の画像がすでにあります'))).toBe(
        '同じ名前の画像がすでにあります',
      );
      expect(uploadErrorMessage(new ApiError(500, 'x'))).toBe('登録できませんでした（500）');
      expect(uploadErrorMessage(new FileReadError())).toBe('ファイルを読み込めませんでした');
      expect(uploadErrorMessage(new TypeError('fetch'))).toBe(
        '登録できませんでした（サーバーに接続できませんでした）',
      );
    });

    it('進み具合と、送れなかったファイルの文言', () => {
      expect(uploadProgressText({ done: 12, total: 30 })).toBe('12 / 30 枚を送信しました');
      expect(uploadFailureText({ name: 'a.png', message: '画像は 10MB までです' })).toBe(
        'a.png：画像は 10MB までです',
      );
    });
  });

  describe('uploadSequentially', () => {
    function candidates(): UploadCandidate[] {
      return toUploadCandidates([
        fakeFile('a.png'),
        fakeFile('bad.gif'),
        fakeFile('b.png'),
        fakeFile('c.png'),
      ]);
    }

    it('確認に通ったファイルだけを、1枚ずつ順に送る（前の1枚が終わるまで次を送らない）', async () => {
      const order: string[] = [];
      let running = 0;
      const send = vi.fn(async (candidate: UploadCandidate) => {
        running += 1;
        expect(running).toBe(1);
        order.push(`start ${candidate.name}`);
        await Promise.resolve();
        order.push(`end ${candidate.name}`);
        running -= 1;
      });

      const summary = await uploadSequentially(candidates(), { send, shouldStop: () => false });

      expect(order).toEqual([
        'start a.png',
        'end a.png',
        'start b.png',
        'end b.png',
        'start c.png',
        'end c.png',
      ]);
      expect(summary).toEqual({ total: 3, done: 3, succeeded: 3, failures: [], aborted: false });
    });

    it('1枚が失敗しても残りを続けて送り、失敗したファイルと API のメッセージを集める', async () => {
      const send = vi.fn(async (candidate: UploadCandidate) => {
        if (candidate.name === 'b.png') throw conflict('同じ名前の画像がすでにあります');
      });

      const summary = await uploadSequentially(candidates(), { send, shouldStop: () => false });

      expect(send).toHaveBeenCalledTimes(3);
      expect(summary).toEqual({
        total: 3,
        done: 3,
        succeeded: 2,
        failures: [{ key: 2, name: 'b.png', message: '同じ名前の画像がすでにあります' }],
        aborted: false,
      });
    });

    it('1枚を送り終えるたびに、進み具合と成功したかを知らせる', async () => {
      const onProgress = vi.fn();
      const send = vi.fn(async (candidate: UploadCandidate) => {
        if (candidate.name === 'b.png')
          throw new ApiError(400, 'x', { detail: '画像は 10MB までです' });
      });

      await uploadSequentially(candidates(), { send, shouldStop: () => false, onProgress });

      expect(
        onProgress.mock.calls.map(([summary, ok]) => [summary.done, summary.total, ok]),
      ).toEqual([
        [1, 3, true],
        [2, 3, false],
        [3, 3, true],
      ]);
    });

    it('中止したら、送っている1枚が終わったところで止める（送ったものは残る）', async () => {
      let stop = false;
      const send = vi.fn(async (candidate: UploadCandidate) => {
        // 1枚目を送っている間に中止を押す
        if (candidate.name === 'a.png') stop = true;
      });

      const summary = await uploadSequentially(candidates(), { send, shouldStop: () => stop });

      expect(send).toHaveBeenCalledTimes(1);
      expect(summary).toEqual({ total: 3, done: 1, succeeded: 1, failures: [], aborted: true });
    });

    it('ログインの期限が切れた（401）ら、残りは送らない', async () => {
      const send = vi.fn(async () => {
        throw new ApiError(401, 'x', { detail: 'ログインしていません' });
      });

      const summary = await uploadSequentially(candidates(), { send, shouldStop: () => false });

      expect(send).toHaveBeenCalledTimes(1);
      expect(summary.done).toBe(1);
      expect(summary.failures).toHaveLength(1);
    });

    it('送れるファイルがなければ、何も送らない', async () => {
      const send = vi.fn();
      const summary = await uploadSequentially(toUploadCandidates([fakeFile('a.gif')]), {
        send,
        shouldStop: () => false,
      });
      expect(send).not.toHaveBeenCalled();
      expect(summary).toEqual({ total: 0, done: 0, succeeded: 0, failures: [], aborted: false });
    });
  });

  describe('createThrottledRefresh（登録中の取り直しを間引く）', () => {
    /** 時計を差し替えて作る */
    function setup() {
      let time = 0;
      const refresh = vi.fn();
      const throttled = createThrottledRefresh(refresh, 3000, () => time);
      return {
        refresh,
        throttled,
        advance: (ms: number) => {
          time += ms;
        },
      };
    }

    it('間隔は 3 秒（画像の一覧の取り直しと同じ）', () => {
      expect(UPLOAD_REFRESH_INTERVAL_MS).toBe(3000);
    });

    it('最初の 1 回はすぐに取り直し、3 秒の間の分は間引いて、送り終えたときにまとめて 1 回取り直す', () => {
      const { refresh, throttled, advance } = setup();

      throttled.request();
      expect(refresh).toHaveBeenCalledTimes(1);
      advance(1000);
      throttled.request();
      advance(1000);
      throttled.request();
      expect(refresh).toHaveBeenCalledTimes(1);

      throttled.flush();
      expect(refresh).toHaveBeenCalledTimes(2);
      // もう一度呼んでも、取り直していない分がなければ何もしない
      throttled.flush();
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it('前に取り直してから 3 秒たっていれば、その 1 枚で取り直す（間引いた分も入る）', () => {
      const { refresh, throttled, advance } = setup();

      throttled.request();
      advance(2999);
      throttled.request();
      expect(refresh).toHaveBeenCalledTimes(1);
      advance(1);
      throttled.request();
      expect(refresh).toHaveBeenCalledTimes(2);
      // 取り直した直後なので、送り終えても取り直さない
      throttled.flush();
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it('1 枚も登録できなかったときは、送り終えても取り直さない', () => {
      const { refresh, throttled } = setup();
      throttled.flush();
      expect(refresh).not.toHaveBeenCalled();
    });
  });
});
