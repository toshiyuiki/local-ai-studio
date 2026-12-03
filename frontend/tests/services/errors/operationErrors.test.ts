import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { toOperationErrorMessage } from '../../../src/services/errors/operationErrors';

describe('toOperationErrorMessage', () => {
  it('API のメッセージがあれば、それを使う', () => {
    expect(
      toOperationErrorMessage(
        new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' }),
        '取り消し',
      ),
    ).toBe('待ち・生成中の生成だけ取り消せます');
    expect(
      toOperationErrorMessage(
        new ApiError(404, 'x', { detail: '3D モデルが見つかりません' }),
        '削除',
      ),
    ).toBe('3D モデルが見つかりません');
  });

  it('API のメッセージがなければ、操作の名前とステータスで作る', () => {
    expect(toOperationErrorMessage(new ApiError(500, 'x'), '削除')).toBe(
      '削除できませんでした（500）',
    );
    expect(toOperationErrorMessage(new ApiError(500, 'x'), '保存')).toBe(
      '保存できませんでした（500）',
    );
  });

  it('サーバーに届かないときは、接続できない文言にする', () => {
    expect(toOperationErrorMessage(new TypeError('x'), '削除')).toBe(
      '削除できませんでした（サーバーに接続できませんでした）',
    );
  });

  it('期限切れ（401）は文言を出さない', () => {
    expect(toOperationErrorMessage(new ApiError(401, 'x'), '削除')).toBeNull();
  });
});
