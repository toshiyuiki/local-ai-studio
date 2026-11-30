import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../services/auth/passwordRules';
import { countChars } from '../../services/text/charCount';

// パスワードの変更画面だけで使う Model（入力の確認）

/** 送信する前に確かめる。問題があればメッセージを、なければ null を返す */
export function validatePasswordChange(
  current: string,
  next: string,
  confirm: string,
): string | null {
  if (current === '' || next === '' || confirm === '') {
    return 'すべての項目を入力してください';
  }
  const length = countChars(next);
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return `新しいパスワードは${PASSWORD_MIN_LENGTH}〜${PASSWORD_MAX_LENGTH}文字で入力してください`;
  }
  if (next !== confirm) {
    return '新しいパスワードと確認が一致しません';
  }
  return null;
}
