import Button from '../../../components/ui/Button';
import Dialog from '../../../components/ui/Dialog';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import TextAreaField from '../../../components/ui/TextAreaField';
import TextField from '../../../components/ui/TextField';
import type { FeatureKey } from '../../../services/projects/types';
import FeatureCheckboxesView, { type FeatureCheckbox } from './FeatureCheckboxesView';

/** 入力欄の名前（エラーを出すもの） */
export type ProjectFormField = 'name' | 'description';

export type ProjectCreateDialogViewProps = {
  name: string;
  description: string;
  features: readonly FeatureCheckbox[];
  /** 入力欄ごとのエラー */
  fieldErrors: Partial<Record<ProjectFormField, string>>;
  /** サーバーが返したエラー（409 など。なければ null） */
  errorMessage: string | null;
  /** 送信中か */
  submitting: boolean;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onFeatureChange: (key: FeatureKey, value: boolean) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

// プロジェクトの追加のダイアログの表示
export default function ProjectCreateDialogView(props: ProjectCreateDialogViewProps) {
  return (
    <Dialog title="プロジェクトを追加" onClose={props.onCancel}>
      <Form className="dialog__form" onSubmit={props.onSubmit}>
        {props.errorMessage && <Message kind="error">{props.errorMessage}</Message>}
        <TextField
          label="名称"
          name="name"
          autoComplete="off"
          value={props.name}
          error={props.fieldErrors.name}
          onChange={(e) => props.onNameChange(e.target.value)}
        />
        <TextAreaField
          label="説明"
          name="description"
          rows={4}
          value={props.description}
          error={props.fieldErrors.description}
          onChange={(e) => props.onDescriptionChange(e.target.value)}
        />
        <FeatureCheckboxesView features={props.features} onChange={props.onFeatureChange} />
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
