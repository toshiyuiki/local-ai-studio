import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Form from '../ui/Form';
import Message from '../ui/Message';
import SaveButton from '../ui/SaveButton';
import TextField from '../ui/TextField';

export type ConversationRenameDialogViewProps = {
  /** 入力したタイトル */
  title: string;
  /** 入力欄の近くに出すエラー（なければ null） */
  titleError: string | null;
  /** サーバーが返したエラー（なければ null） */
  errorMessage: string | null;
  submitting: boolean;
  onTitleChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

// 会話のタイトルの変更のダイアログの表示
export default function ConversationRenameDialogView(props: ConversationRenameDialogViewProps) {
  return (
    <Dialog title="名前を変更" onClose={props.onCancel}>
      <Form className="dialog__form" onSubmit={props.onSubmit}>
        {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
        <TextField
          label="タイトル"
          name="title"
          value={props.title}
          error={props.titleError}
          onChange={(e) => props.onTitleChange(e.target.value)}
        />
        <div className="dialog__actions">
          <Button variant="ghost" onClick={props.onCancel} disabled={props.submitting}>
            キャンセル
          </Button>
          <SaveButton saving={props.submitting} disabled={props.submitting} />
        </div>
      </Form>
    </Dialog>
  );
}
