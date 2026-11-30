import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  archiveErrorMessage,
  archiveSuccessMessage,
  errorMessage,
  successMessage,
} from '../../../src/pages/admin/formMessage';

describe('successMessage・errorMessage', () => {
  it('種類と文言', () => {
    expect(successMessage('保存しました')).toEqual({ kind: 'success', text: '保存しました' });
    expect(errorMessage('保存できませんでした')).toEqual({
      kind: 'error',
      text: '保存できませんでした',
    });
  });
});

describe('archiveSuccessMessage', () => {
  it('アーカイブ・解除', () => {
    expect(archiveSuccessMessage(true)).toEqual({ kind: 'success', text: 'アーカイブしました' });
    expect(archiveSuccessMessage(false)).toEqual({
      kind: 'success',
      text: 'アーカイブを解除しました',
    });
  });
});

describe('archiveErrorMessage', () => {
  it('アーカイブ・解除のエラー（detail がなければ「〜できませんでした（番号）」）', () => {
    expect(archiveErrorMessage(new ApiError(500, 'x'), true)).toEqual({
      kind: 'error',
      text: 'アーカイブできませんでした（500）',
    });
    expect(archiveErrorMessage(new TypeError('x'), false)).toEqual({
      kind: 'error',
      text: 'アーカイブを解除できませんでした（サーバーに接続できませんでした）',
    });
  });
});
