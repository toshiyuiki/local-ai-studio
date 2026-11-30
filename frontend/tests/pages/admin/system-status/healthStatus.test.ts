import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import {
  statusLabel,
  toHealthDisplay,
  toHealthErrorState,
} from '../../../../src/pages/admin/system-status/healthStatus';

describe('healthStatus', () => {
  it.each([
    ['ok', '正常'],
    ['error', '異常'],
    [undefined, '不明'],
  ] as const)('statusLabel(%s) は「%s」', (value, expected) => {
    expect(statusLabel(value)).toBe(expected);
  });

  it('確認中は loading: true', () => {
    expect(toHealthDisplay({ kind: 'loading' })).toEqual({ loading: true });
  });

  it('正常時は backend と DB を「正常」とし、エラーはない', () => {
    expect(toHealthDisplay({ kind: 'loaded', health: { status: 'ok', db: 'ok' } })).toEqual({
      loading: false,
      backend: '正常',
      db: '正常',
      errorMessage: null,
    });
  });

  it('DB 異常（503、本文あり）のときは、どちらも「異常」とし、ステータス番号を出す', () => {
    const error = new ApiError(503, 'API エラー（503）', { status: 'error', db: 'error' });
    expect(toHealthDisplay(toHealthErrorState(error))).toEqual({
      loading: false,
      backend: '異常',
      db: '異常',
      errorMessage: 'API エラー（503）',
    });
  });

  it('本文のないエラー（502 など）のときは、backend を「異常」、DB を「不明」とする', () => {
    const error = new ApiError(502, 'API エラー（502）');
    expect(toHealthDisplay(toHealthErrorState(error))).toEqual({
      loading: false,
      backend: '異常',
      db: '不明',
      errorMessage: 'API エラー（502）',
    });
  });

  it('backend に接続できないときは、接続できない旨を出す', () => {
    expect(toHealthDisplay(toHealthErrorState(new TypeError('Failed to fetch')))).toEqual({
      loading: false,
      backend: '異常',
      db: '不明',
      errorMessage: 'backend に接続できませんでした',
    });
  });
});
