import Button from '../../../components/ui/Button';
import Dialog from '../../../components/ui/Dialog';
import FileDropZone from '../../../components/ui/FileDropZone';
import FileInput from '../../../components/ui/FileInput';
import Message from '../../../components/ui/Message';

/** 選んだファイル 1つ分の表示 */
export type UploadFileRow = {
  /** 選んだ順の番号 */
  key: number;
  name: string;
  /** 「512KB」の形 */
  size: string;
  /** 送る前の確認に通らなかった理由（通れば null） */
  problem: string | null;
};

/** 送れなかったファイル 1つ分の表示 */
export type UploadFailureRow = {
  key: number;
  /** 「○○：（API のメッセージ）」 */
  text: string;
};

export type ImageUploadDialogViewProps = {
  /** ファイルを選ぶ欄の accept の値（「.jpg,.jpeg,.png,.webp」） */
  accept: string;
  /** 選んだファイル（選んだ順） */
  files: readonly UploadFileRow[];
  /** 選んだ数が多すぎるときの文言（なければ null） */
  tooManyMessage: string | null;
  /** 進み具合（「12 / 30 枚を送信しました」。送る前は null） */
  progress: string | null;
  /** 中止したときの文言（なければ null） */
  abortedMessage: string | null;
  /** 送れなかったファイル（送り終えたあとに出す） */
  failures: readonly UploadFailureRow[];
  /** 送っている間か */
  uploading: boolean;
  /** 中止を押したあと、送っている1枚が終わるのを待っている間か */
  stopping: boolean;
  /** 「登録する」を押せるか（送れるファイルがあり、送っていない） */
  canSubmit: boolean;
  /** ファイルを選んだ・ドロップしたとき（選んだ順） */
  onFilesSelected: (files: File[]) => void;
  onSubmit: () => void;
  onStop: () => void;
  onCancel: () => void;
};

// 画像の追加のダイアログの表示（ファイルを選ぶ欄・ドラッグ＆ドロップの領域・選んだファイルの一覧・進み具合・結果）
export default function ImageUploadDialogView(props: ImageUploadDialogViewProps) {
  return (
    <Dialog title="画像を追加" onClose={props.onCancel}>
      <div className="form-field">
        <label className="form-field__label" htmlFor="library-image-files">
          登録する画像（JPEG・PNG・WebP、1枚 10MB まで）
        </label>
        <FileInput
          id="library-image-files"
          accept={props.accept}
          multiple
          disabled={props.uploading}
          onFilesSelected={props.onFilesSelected}
        />
      </div>
      <FileDropZone
        testId="image-drop-zone"
        disabled={props.uploading}
        onFilesSelected={props.onFilesSelected}
      >
        ここに画像をドラッグ＆ドロップしても選べます
      </FileDropZone>
      {props.tooManyMessage && <Message kind="error">{props.tooManyMessage}</Message>}
      {props.files.length > 0 && (
        <ul className="upload-files" aria-label="選んだ画像">
          {props.files.map((file) => (
            <li key={file.key}>
              <span className="upload-files__name" title={file.name}>
                {file.name}
              </span>
              <span className="upload-files__size">{file.size}</span>
              {file.problem && <span className="text-danger">{file.problem}</span>}
            </li>
          ))}
        </ul>
      )}
      {props.progress && (
        <p role="status" aria-live="polite">
          {props.progress}
        </p>
      )}
      {props.abortedMessage && <Message kind="info">{props.abortedMessage}</Message>}
      {props.failures.length > 0 && (
        <div>
          <p>登録できなかった画像</p>
          <ul className="upload-results" aria-label="登録できなかった画像">
            {props.failures.map((failure) => (
              <li key={failure.key} className="text-danger">
                {failure.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="dialog__actions">
        {props.uploading ? (
          <Button onClick={props.onStop} disabled={props.stopping}>
            {props.stopping ? '中止しています…' : '中止'}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={props.onCancel}>
              閉じる
            </Button>
            <Button variant="primary" onClick={props.onSubmit} disabled={!props.canSubmit}>
              登録する
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
