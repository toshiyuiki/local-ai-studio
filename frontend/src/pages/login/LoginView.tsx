import type { FormEvent } from 'react';
import Footer from '../../components/Footer';
import Button from '../../components/ui/Button';
import Message from '../../components/ui/Message';
import TextField from '../../components/ui/TextField';

export type LoginViewProps = {
  loginId: string;
  password: string;
  /** 送信中か */
  submitting: boolean;
  /** ログインのボタンを押せるか */
  canSubmit: boolean;
  /** エラーのメッセージ（なければ null） */
  errorMessage: string | null;
  /** お知らせ（期限切れなど。なければ null） */
  infoMessage: string | null;
  onLoginIdChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

// ログイン画面の表示（ヘッダー・サイドバーなし）
export default function LoginView(props: LoginViewProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <div className="login-page">
      {/* フォームは残りの高さの中央、フッターは画面の下（17_screen_layout.md の「12.」） */}
      <div className="login-page__body">
        <form className="login-form" onSubmit={handleSubmit} aria-label="ログイン">
          <p className="login-form__service">ローカルAIスタジオ</p>
          <h1 className="login-form__title">ログイン</h1>
          {props.infoMessage && <Message kind="info">{props.infoMessage}</Message>}
          {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
          <TextField
            label="ログイン ID"
            type="text"
            name="login_id"
            autoComplete="username"
            value={props.loginId}
            onChange={(e) => props.onLoginIdChange(e.target.value)}
          />
          <TextField
            label="パスワード"
            type="password"
            name="password"
            autoComplete="current-password"
            value={props.password}
            onChange={(e) => props.onPasswordChange(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!props.canSubmit}>
            {props.submitting ? 'ログイン中…' : 'ログイン'}
          </Button>
        </form>
      </div>
      <Footer />
    </div>
  );
}
