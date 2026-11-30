import { describe, expect, it } from 'vitest';
import {
  changedUserFields,
  deactivateConfirmMessage,
  passwordResetConfirmMessage,
  toUserBasicDraft,
} from '../../../../src/pages/admin/users/userDetailForm';
import { ADMIN_USER_DETAIL } from '../../../helpers/adminFixtures';

describe('userDetailForm', () => {
  it('サーバーの値から入力の初期値を作る', () => {
    expect(toUserBasicDraft(ADMIN_USER_DETAIL)).toEqual({
      displayName: '山田',
      role: 'user',
      isActive: true,
    });
  });

  it('変えた項目だけを取り出す', () => {
    const draft = toUserBasicDraft(ADMIN_USER_DETAIL);
    expect(changedUserFields(ADMIN_USER_DETAIL, draft)).toEqual({});
    expect(changedUserFields(ADMIN_USER_DETAIL, { ...draft, displayName: '山田 太郎' })).toEqual({
      display_name: '山田 太郎',
    });
    expect(
      changedUserFields(ADMIN_USER_DETAIL, { ...draft, role: 'admin', isActive: false }),
    ).toEqual({ role: 'admin', is_active: false });
  });

  it('確認の文言', () => {
    expect(deactivateConfirmMessage('山田')).toBe(
      '山田さんを無効にします。ログイン中であればすぐにログアウトされます',
    );
    expect(passwordResetConfirmMessage('山田')).toContain(
      'ログイン中であればすぐにログアウトされます',
    );
  });
});
