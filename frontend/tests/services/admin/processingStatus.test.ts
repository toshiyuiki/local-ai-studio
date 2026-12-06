import { describe, expect, it } from 'vitest';
import {
  hasInProgressItems,
  PROCESSING_POLL_INTERVAL_MS,
  PROCESSING_STATUS_TONES,
  processingRefetchInterval,
  processingStatusLabel,
} from '../../../src/services/admin/processingStatus';
import { UPLOAD_REFRESH_INTERVAL_MS } from '../../../src/services/admin/imageUpload';
import {
  DOCUMENT_READY,
  knowledgeDocument,
  LIBRARY_IMAGE_READY,
  libraryImage,
} from '../../helpers/adminFixtures';

describe('admin/processingStatus', () => {
  it('待機中・処理中の文書が1つでもあれば true（なし・空は false）', () => {
    expect(hasInProgressItems(undefined)).toBe(false);
    expect(hasInProgressItems([])).toBe(false);
    expect(
      hasInProgressItems([DOCUMENT_READY, knowledgeDocument({ id: 6, status: 'error' })]),
    ).toBe(false);
    expect(
      hasInProgressItems([DOCUMENT_READY, knowledgeDocument({ id: 6, status: 'pending' })]),
    ).toBe(true);
    expect(hasInProgressItems([knowledgeDocument({ status: 'processing' })])).toBe(true);
  });

  it('待機中・処理中の画像が1つでもあれば true', () => {
    expect(hasInProgressItems([LIBRARY_IMAGE_READY, libraryImage({ status: 'error' })])).toBe(
      false,
    );
    expect(hasInProgressItems([libraryImage({ status: 'pending' })])).toBe(true);
    expect(hasInProgressItems([libraryImage({ status: 'processing' })])).toBe(true);
  });

  it('待機中・処理中のものがあるときだけ、3 秒ごとに取り直す', () => {
    expect(PROCESSING_POLL_INTERVAL_MS).toBe(3000);
    expect(processingRefetchInterval(undefined)).toBe(false);
    expect(processingRefetchInterval([DOCUMENT_READY])).toBe(false);
    expect(processingRefetchInterval([libraryImage({ status: 'pending' })])).toBe(3000);
    expect(processingRefetchInterval([knowledgeDocument({ status: 'processing' })])).toBe(3000);
  });

  it('登録中の取り直しの最短の間隔も、一覧の取り直しの間隔と同じ', () => {
    expect(UPLOAD_REFRESH_INTERVAL_MS).toBe(PROCESSING_POLL_INTERVAL_MS);
  });

  it('状態を表示の文言にする', () => {
    expect(processingStatusLabel('pending')).toBe('待機中');
    expect(processingStatusLabel('processing')).toBe('処理中');
    expect(processingStatusLabel('ready')).toBe('完了');
    expect(processingStatusLabel('error')).toBe('エラー');
  });

  it('状態の文字の色：待機中・処理中は warning、完了は success、エラーは danger', () => {
    expect(PROCESSING_STATUS_TONES).toEqual({
      pending: 'warning',
      processing: 'warning',
      ready: 'success',
      error: 'danger',
    });
  });
});
