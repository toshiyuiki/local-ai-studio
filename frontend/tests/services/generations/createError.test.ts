import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { toCreateErrorActionWith } from '../../../src/services/generations/createError';

const RULES = { detailStatuses: [400, 409], refetchProjectStatuses: [400] };
const NO_RULES = { detailStatuses: [], refetchProjectStatuses: [] };

describe('generations/createError', () => {
  it('接続できないときは、接続できない文言にする', () => {
    expect(toCreateErrorActionWith(new TypeError('x'), RULES)).toEqual({
      message: '生成を始められませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
    });
  });

  it('401 は文言を出さない（ログイン画面へ移る）', () => {
    expect(toCreateErrorActionWith(new ApiError(401, 'x', {}), RULES)).toEqual({
      message: null,
      refetchProject: false,
    });
  });

  it('403 は API の文言（なければなし）を出し、どの画面でもプロジェクトを取り直す', () => {
    expect(
      toCreateErrorActionWith(new ApiError(403, 'x', { detail: '使えません' }), NO_RULES),
    ).toEqual({ message: '使えません', refetchProject: true });
    expect(toCreateErrorActionWith(new ApiError(403, 'x', {}), NO_RULES)).toEqual({
      message: null,
      refetchProject: true,
    });
  });

  it('画面ごとに決めた状態は、API の文言（なければ状態の入った文言）を出す', () => {
    expect(
      toCreateErrorActionWith(new ApiError(409, 'x', { detail: '待ちが 3 件です' }), RULES),
    ).toEqual({ message: '待ちが 3 件です', refetchProject: false });
    expect(toCreateErrorActionWith(new ApiError(409, 'x', {}), RULES)).toEqual({
      message: '生成を始められませんでした（409）',
      refetchProject: false,
    });
  });

  it('プロジェクトを取り直す状態として渡した状態は、取り直す', () => {
    expect(
      toCreateErrorActionWith(new ApiError(400, 'x', { detail: 'モデルがありません' }), RULES),
    ).toEqual({ message: 'モデルがありません', refetchProject: true });
  });

  it('決めていない状態は、API の文言を使わず、状態の入った文言にする', () => {
    expect(
      toCreateErrorActionWith(new ApiError(400, 'x', { detail: 'モデルがありません' }), NO_RULES),
    ).toEqual({ message: '生成を始められませんでした（400）', refetchProject: false });
    expect(toCreateErrorActionWith(new ApiError(500, 'x', {}), RULES)).toEqual({
      message: '生成を始められませんでした（500）',
      refetchProject: false,
    });
  });
});
