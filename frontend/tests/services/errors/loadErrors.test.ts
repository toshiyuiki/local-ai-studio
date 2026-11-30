import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  isLoadingQuery,
  isNotFoundError,
  toLoadErrorMessage,
} from '../../../src/services/errors/loadErrors';

describe('toLoadErrorMessage', () => {
  it('読み込み', () => {
    expect(toLoadErrorMessage(new ApiError(500, 'x'), '会話')).toBe(
      '会話を読み込めませんでした（500）',
    );
    expect(toLoadErrorMessage(new TypeError('x'), '会話')).toBe(
      '会話を読み込めませんでした（サーバーに接続できませんでした）',
    );
  });
});

describe('isNotFoundError', () => {
  it('404 だけを見つからないとする', () => {
    expect(isNotFoundError(new ApiError(404, 'x'))).toBe(true);
    expect(isNotFoundError(new ApiError(403, 'x'))).toBe(false);
    expect(isNotFoundError(new ApiError(400, 'x'))).toBe(false);
    expect(isNotFoundError(new TypeError('x'))).toBe(false);
  });
});

describe('isLoadingQuery', () => {
  const base = { isPending: false, isError: false, isFetching: false };

  it('取得中は読み込み中', () => {
    expect(isLoadingQuery({ ...base, isPending: true, isFetching: true })).toBe(true);
  });

  it('失敗したあとの取り直しの間も読み込み中', () => {
    expect(isLoadingQuery({ ...base, isError: true, isFetching: true })).toBe(true);
  });

  it('失敗して取り直していないときは読み込み中でない', () => {
    expect(isLoadingQuery({ ...base, isError: true })).toBe(false);
  });

  it('読み込めたあとの取り直しは読み込み中でない', () => {
    expect(isLoadingQuery({ ...base, isFetching: true })).toBe(false);
  });
});
