import type { FormEvent } from 'react';
import Button from '../../components/ui/Button';
import OptionalMessage from '../../components/ui/OptionalMessage';
import TextField from '../../components/ui/TextField';

/** 画面に表示するメッセージ */
export type PasswordChangeMessage = { kind: 'success' | 'error'; text: string };

export type PasswordChangeViewProps = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  /** 送信中か */
  submitting: boolean;
  /** 表示するメッセージ（なければ null） */
  message: PasswordChangeMessage | null;
  onCurrentPasswordChange: (value: string) => void;
  onNewPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

// パスワードの変更画面の表示
export default function PasswordChangeView(props: PasswordChangeViewProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <section>
      <h1>パスワードの変更</h1>
      <form className="password-form" onSubmit={handleSubmit} aria-label="パスワードの変更">
        <OptionalMessage message={props.message} />
        <TextField
          label="今のパスワード"
          type="password"
          name="current_password"
          autoComplete="current-password"
          value={props.currentPassword}
          onChange={(e) => props.onCurrentPasswordChange(e.target.value)}
        />
        <TextField
          label="新しいパスワード"
          type="password"
          name="new_password"
          autoComplete="new-password"
          value={props.newPassword}
          onChange={(e) => props.onNewPasswordChange(e.target.value)}
        />
        <TextField
          label="新しいパスワード（確認）"
          type="password"
          name="confirm_password"
          autoComplete="new-password"
          value={props.confirmPassword}
          onChange={(e) => props.onConfirmPasswordChange(e.target.value)}
        />
        <Button type="submit" variant="primary" disabled={props.submitting}>
          変更する
        </Button>
      </form>
    </section>
  );
}
