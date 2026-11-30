import Form from '../../components/ui/Form';
import OptionalMessage from '../../components/ui/OptionalMessage';
import SaveButton from '../../components/ui/SaveButton';
import TextAreaField from '../../components/ui/TextAreaField';
import TextField from '../../components/ui/TextField';
import type { FormMessage } from './formMessage';

/** 名称と説明だけの「基本の情報」の区画（ナレッジ・画像ライブラリの詳細で共通） */
export type NameDescriptionSectionProps = {
  name: string;
  description: string;
  fieldErrors: Partial<Record<'name' | 'description', string>>;
  /** 「保存する」を押せるか（変えた項目があり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onSave: () => void;
};

export type NameDescriptionSectionViewProps = NameDescriptionSectionProps & {
  /** 見出しの id（区画の読み上げ名に使う。画面ごとに変える） */
  headingId: string;
};

// 管理画面の詳細の「基本の情報」の区画の表示（名称・説明と「保存する」）
export default function NameDescriptionSectionView(props: NameDescriptionSectionViewProps) {
  return (
    <section className="admin-section" aria-labelledby={props.headingId}>
      <h2 id={props.headingId}>基本の情報</h2>
      <Form className="admin-form" onSubmit={props.onSave}>
        <OptionalMessage message={props.message} />
        <TextField
          label="名称"
          name="name"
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
        <div>
          <SaveButton saving={props.saving} disabled={!props.canSave} />
        </div>
      </Form>
    </section>
  );
}
