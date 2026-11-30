import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  FORBIDDEN_MESSAGE,
  toLoadErrorMessage,
  toMutationErrorMessage,
} from '../../../src/services/admin/errorMessages';

describe('admin/errorMessages', () => {
  it('作成・変更のエラー：サーバーのメッセージ（detail）があればそれを使う', () => {
    const conflict = new ApiError(409, 'x', { detail: 'このログイン ID はすでに使われています' });
    expect(toMutationErrorMessage(conflict, '追加')).toBe('このログイン ID はすでに使われています');
  });

  it('作成・変更のエラー：403 は権限がない旨、detail がなければエラー番号、接続できなければその旨', () => {
    expect(toMutationErrorMessage(new ApiError(403, 'x', { detail: '...' }), '保存')).toBe(
      FORBIDDEN_MESSAGE,
    );
    expect(toMutationErrorMessage(new ApiError(500, 'x'), '保存')).toBe(
      '保存できませんでした（500）',
    );
    // 422 の detail は配列なので、エラー番号を出す
    expect(toMutationErrorMessage(new ApiError(422, 'x', { detail: [{ msg: 'x' }] }), '保存')).toBe(
      '保存できませんでした（422）',
    );
    expect(toMutationErrorMessage(new TypeError('Failed to fetch'), '保存')).toBe(
      '保存できませんでした（サーバーに接続できませんでした）',
    );
  });

  it('取得のエラー', () => {
    expect(toLoadErrorMessage(new ApiError(403, 'x'), 'ユーザーの一覧')).toBe(FORBIDDEN_MESSAGE);
    expect(toLoadErrorMessage(new ApiError(500, 'x'), 'ユーザーの一覧')).toBe(
      'ユーザーの一覧を読み込めませんでした（500）',
    );
    expect(toLoadErrorMessage(new TypeError('x'), 'ユーザーの一覧')).toBe(
      'ユーザーの一覧を読み込めませんでした（サーバーに接続できませんでした）',
    );
  });
});
