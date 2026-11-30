import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import Form from '../../../components/ui/Form';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import SelectField, { type SelectOption } from '../../../components/ui/SelectField';
import Table, { type TableColumn } from '../../../components/ui/Table';
import TextField from '../../../components/ui/TextField';
import type { UserRole } from '../../../services/admin/types';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import RoleSelectFieldView from './RoleSelectFieldView';

/** 参加しているプロジェクトの行 */
export type UserProjectRow = {
  id: number;
  name: string;
  /** プロジェクトの詳細の画面のパス */
  detailPath: string;
  /** 「利用中」「アーカイブ済み」 */
  status: string;
  /** 追加した日時（「2026-11-13 10:00」の形） */
  joinedAt: string;
};

/** 基本の情報の区画 */
export type UserBasicSectionProps = {
  loginId: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  displayNameError: string | null;
  /** ロールと状態を変えられるか（自分自身のときは変えられない） */
  canChangeRoleAndStatus: boolean;
  /** 「保存する」を押せるか（変えた項目があり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onDisplayNameChange: (value: string) => void;
  onRoleChange: (value: UserRole) => void;
  onActiveChange: (value: boolean) => void;
  onSave: () => void;
};

/** パスワードの再設定の区画 */
export type UserPasswordSectionProps = {
  password: string;
  error: string | null;
  submitting: boolean;
  message: FormMessage | null;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

export type UserDetailViewProps = {
  /** 取得中・エラー・見つからないときの表示（読み込めたときは null） */
  status: LoadStatus | null;
  onReload: () => void;
  basic: UserBasicSectionProps | null;
  /** パスワードの再設定（自分自身のときは null で、パスワードの変更画面へのリンクを出す） */
  password: UserPasswordSectionProps | null;
  /** 自分自身か */
  isSelf: boolean;
  projects: readonly UserProjectRow[];
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

const ACTIVE_OPTIONS: readonly SelectOption[] = [
  { value: 'active', label: '有効' },
  { value: 'inactive', label: '無効' },
];

const PROJECT_COLUMNS: readonly TableColumn<UserProjectRow>[] = [
  {
    key: 'name',
    header: 'プロジェクト名',
    render: (row) => <Link to={row.detailPath}>{row.name}</Link>,
  },
  { key: 'status', header: '状態', render: (row) => row.status },
  { key: 'joinedAt', header: '追加した日時', render: (row) => row.joinedAt },
];

function BasicSection(props: UserBasicSectionProps) {
  return (
    <section className="admin-section" aria-labelledby="user-basic-heading">
      <h2 id="user-basic-heading">基本の情報</h2>
      <Form className="admin-form" onSubmit={props.onSave}>
        <OptionalMessage message={props.message} />
        <TextField label="ログイン ID" name="login_id" value={props.loginId} readOnly />
        <TextField
          label="表示名"
          name="display_name"
          value={props.displayName}
          error={props.displayNameError}
          onChange={(e) => props.onDisplayNameChange(e.target.value)}
        />
        <RoleSelectFieldView
          value={props.role}
          disabled={!props.canChangeRoleAndStatus}
          onChange={props.onRoleChange}
        />
        <SelectField
          label="状態"
          name="is_active"
          options={ACTIVE_OPTIONS}
          value={props.isActive ? 'active' : 'inactive'}
          disabled={!props.canChangeRoleAndStatus}
          onChange={(e) => props.onActiveChange(e.target.value === 'active')}
        />
        {!props.canChangeRoleAndStatus && (
          <p className="form-note">自分自身のロールと状態は変えられません</p>
        )}
        <div>
          <SaveButton saving={props.saving} disabled={!props.canSave} />
        </div>
      </Form>
    </section>
  );
}

function PasswordSection(props: UserPasswordSectionProps) {
  return (
    <section className="admin-section" aria-labelledby="user-password-heading">
      <h2 id="user-password-heading">パスワードの再設定</h2>
      <Form className="admin-form" onSubmit={props.onSubmit}>
        <OptionalMessage message={props.message} />
        <TextField
          label="新しいパスワード"
          type="password"
          name="password"
          autoComplete="new-password"
          value={props.password}
          error={props.error}
          onChange={(e) => props.onPasswordChange(e.target.value)}
        />
        <div>
          <Button type="submit" variant="primary" disabled={props.submitting}>
            {props.submitting ? '再設定中…' : '再設定する'}
          </Button>
        </div>
      </Form>
    </section>
  );
}

// ユーザーの詳細・変更の表示（/admin/users/:userId）
export default function UserDetailView(props: UserDetailViewProps) {
  return (
    <section>
      <p>
        <Link to="/admin/users">ユーザーの一覧へ戻る</Link>
      </p>
      <h1>ユーザーの詳細</h1>
      {props.status ? (
        <LoadStatusView
          status={props.status}
          onReload={props.onReload}
          notFound={{
            message: 'ユーザーが見つかりません',
            linkTo: '/admin/users',
            linkLabel: 'ユーザーの一覧へ',
          }}
        />
      ) : (
        <>
          {props.basic && <BasicSection {...props.basic} />}
          {props.password ? (
            <PasswordSection {...props.password} />
          ) : (
            props.isSelf && (
              <section className="admin-section" aria-labelledby="user-password-heading">
                <h2 id="user-password-heading">パスワード</h2>
                <p>
                  自分のパスワードは
                  <Link to="/account/password">パスワードの変更</Link>
                  の画面で変更してください
                </p>
              </section>
            )
          )}
          <section className="admin-section" aria-labelledby="user-projects-heading">
            <h2 id="user-projects-heading">参加しているプロジェクト</h2>
            <Table
              label="参加しているプロジェクト"
              columns={PROJECT_COLUMNS}
              rows={props.projects}
              rowKey={(row) => row.id}
              emptyMessage="参加しているプロジェクトはありません"
            />
          </section>
        </>
      )}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
