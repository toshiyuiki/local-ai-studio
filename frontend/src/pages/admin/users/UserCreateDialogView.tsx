import Button from '../../../components/ui/Button';
import Dialog from '../../../components/ui/Dialog';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import TextField from '../../../components/ui/TextField';
import type { UserRole } from '../../../services/admin/types';
import RoleSelectFieldView from './RoleSelectFieldView';

/** 入力欄の名前 */
export type UserCreateField = 'loginId' | 'displayName' | 'password';

export type UserCreateDialogViewProps = {
  loginId: string;
  displayName: string;
  password: string;
  role: UserRole;
  /** 入力欄ごとのエラー */
  fieldErrors: Partial<Record<UserCreateField, string>>;
  /** サーバーが返したエラー（409 など。なければ null） */
  errorMessage: string | null;
  /** 送信中か */
  submitting: boolean;
  onLoginIdChange: (value: string) => void;
  onDisplayNameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onRoleChange: (value: UserRole) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

// ユーザーの追加のダイアログの表示
export default function UserCreateDialogView(props: UserCreateDialogViewProps) {
  return (
    <Dialog title="ユーザーを追加" onClose={props.onCancel}>
      <Form className="dialog__form" onSubmit={props.onSubmit}>
        {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
        <TextField
          label="ログイン ID"
          name="login_id"
          autoComplete="off"
          value={props.loginId}
          error={props.fieldErrors.loginId}
          onChange={(e) => props.onLoginIdChange(e.target.value)}
        />
        <TextField
          label="表示名"
          name="display_name"
          autoComplete="off"
          value={props.displayName}
          error={props.fieldErrors.displayName}
          onChange={(e) => props.onDisplayNameChange(e.target.value)}
        />
        <TextField
          label="パスワード"
          type="password"
          name="password"
          autoComplete="new-password"
          value={props.password}
          error={props.fieldErrors.password}
          onChange={(e) => props.onPasswordChange(e.target.value)}
        />
        <RoleSelectFieldView value={props.role} onChange={props.onRoleChange} />
        <div className="dialog__actions">
          <Button variant="ghost" onClick={props.onCancel} disabled={props.submitting}>
            キャンセル
          </Button>
          <Button type="submit" variant="primary" disabled={props.submitting}>
            {props.submitting ? '追加中…' : '追加する'}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
