import Button from '../../../components/ui/Button';
import Dialog from '../../../components/ui/Dialog';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import SelectField, { type SelectOption } from '../../../components/ui/SelectField';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

export type MemberAddDialogViewProps = {
  /** ユーザーの一覧の取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 選択肢（まだメンバーでないユーザー） */
  options: readonly SelectOption[];
  /** 選んだユーザーの ID（選んでいなければ空文字） */
  selectedUserId: string;
  /** サーバーが返したエラー（409 など。なければ null） */
  errorMessage: string | null;
  /** 「追加する」を押せるか */
  canSubmit: boolean;
  submitting: boolean;
  onSelect: (userId: string) => void;
  onReload: () => void;
  onSubmit: () => void;
  onCancel: () => void;
};

// メンバーの追加のダイアログの表示
export default function MemberAddDialogView(props: MemberAddDialogViewProps) {
  function content() {
    if (props.status) {
      return <LoadStatusView status={props.status} onReload={props.onReload} />;
    }
    if (props.options.length === 0) {
      return <p>追加できるユーザーがいません</p>;
    }
    return (
      <SelectField
        label="ユーザー"
        name="user_id"
        options={[{ value: '', label: '選択してください' }, ...props.options]}
        value={props.selectedUserId}
        onChange={(e) => props.onSelect(e.target.value)}
      />
    );
  }

  return (
    <Dialog title="メンバーを追加" onClose={props.onCancel}>
      <Form className="dialog__form" onSubmit={props.onSubmit}>
        {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
        {content()}
        <div className="dialog__actions">
          <Button variant="ghost" onClick={props.onCancel} disabled={props.submitting}>
            キャンセル
          </Button>
          <Button type="submit" variant="primary" disabled={!props.canSubmit}>
            {props.submitting ? '追加中…' : '追加する'}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
