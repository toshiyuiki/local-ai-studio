import { useState } from 'react';
import { changePassword } from '../../services/auth/authApi';
import type { PasswordChangeMessage, PasswordChangeViewProps } from './PasswordChangeView';
import { PASSWORD_CHANGED_MESSAGE, toPasswordChangeErrorMessage } from './passwordChangeMessages';
import { validatePasswordChange } from './passwordValidation';

// パスワードの変更画面の Presenter
export function usePasswordChangePresenter(): { viewProps: PasswordChangeViewProps } {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<PasswordChangeMessage | null>(null);

  async function submit() {
    if (submitting) return;
    const invalid = validatePasswordChange(currentPassword, newPassword, confirmPassword);
    if (invalid) {
      setMessage({ kind: 'error', text: invalid });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage({ kind: 'success', text: PASSWORD_CHANGED_MESSAGE });
    } catch (e: unknown) {
      // 401 のときは、api/client.ts の処理でログイン状態が消え、ログイン画面へ移る
      setMessage({ kind: 'error', text: toPasswordChangeErrorMessage(e) });
    } finally {
      setSubmitting(false);
    }
  }

  return {
    viewProps: {
      currentPassword,
      newPassword,
      confirmPassword,
      submitting,
      message,
      onCurrentPasswordChange: setCurrentPassword,
      onNewPasswordChange: setNewPassword,
      onConfirmPasswordChange: setConfirmPassword,
      onSubmit: () => void submit(),
    },
  };
}
