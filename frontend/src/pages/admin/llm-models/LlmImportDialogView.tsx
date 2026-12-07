import Button from '../../../components/ui/Button';
import Dialog from '../../../components/ui/Dialog';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import TextField from '../../../components/ui/TextField';

export type LlmImportDialogViewProps = {
  /** 取り込むファイルの名前 */
  fileName: string;
  modelName: string;
  /** モデル名のエラー（なければ undefined） */
  nameError: string | undefined;
  /** サーバーが返したエラー（409・400 など。なければ null） */
  errorMessage: string | null;
  /** 取り込みの途中か */
  submitting: boolean;
  /** 「取り込む」を押せるか（モデル名が空・取り込みの途中は押せない） */
  canSubmit: boolean;
  onModelNameChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

// モデル名の入力欄の説明の id（入力欄の説明として読み上げる）
const HINT_ID = 'llm-import-model-name-hint';

// 取り込みのダイアログの表示（12_screen_chat.md の「8.」）
export default function LlmImportDialogView(props: LlmImportDialogViewProps) {
  return (
    <Dialog title="LLM の取り込み" onClose={props.onCancel}>
      <Form className="dialog__form" onSubmit={props.onSubmit}>
        {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
        <p>
          ファイル：<code>{props.fileName}</code>
        </p>
        <TextField
          label="モデル名"
          name="model_name"
          autoComplete="off"
          value={props.modelName}
          error={props.nameError}
          aria-describedby={HINT_ID}
          disabled={props.submitting}
          onChange={(e) => props.onModelNameChange(e.target.value)}
        />
        <p id={HINT_ID} className="form-note">
          英小文字・数字・「.」「_」「-」。「:」のあとにタグを付けられます（付けないときは「:latest」になります）
        </p>
        {props.submitting && (
          <p role="status">取り込んでいます。ファイルの大きさによっては、数分かかります。</p>
        )}
        <div className="dialog__actions">
          <Button variant="ghost" onClick={props.onCancel} disabled={props.submitting}>
            キャンセル
          </Button>
          <Button type="submit" variant="primary" disabled={!props.canSubmit}>
            {props.submitting ? '取り込み中…' : '取り込む'}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
