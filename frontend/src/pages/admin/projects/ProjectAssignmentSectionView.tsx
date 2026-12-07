import { Link } from 'react-router';
import CheckboxField from '../../../components/ui/CheckboxField';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import type { AssignmentTexts } from './projectAssignments';

/** チェックボックス 1つ分 */
export type AssignmentCheckbox = {
  id: number;
  /** 「社内規程」「古い規程（アーカイブ済み）」 */
  label: string;
  checked: boolean;
};

export type ProjectAssignmentSectionViewProps = {
  /** 区画の文言（ナレッジか画像ライブラリか） */
  texts: AssignmentTexts;
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 区画の上に出す注意（RAG・画像検索が無効） */
  notices: readonly string[];
  items: readonly AssignmentCheckbox[];
  /** 「保存する」を押せるか（変えたものがあり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onReload: () => void;
  onChange: (id: number, checked: boolean) => void;
  onSave: () => void;
};

// プロジェクトの詳細の「利用できるナレッジ」「利用できる画像ライブラリ」の区画の表示
export default function ProjectAssignmentSectionView(props: ProjectAssignmentSectionViewProps) {
  const { texts } = props;
  return (
    <section className="admin-section" aria-labelledby={texts.headingId}>
      <h2 id={texts.headingId}>{texts.heading}</h2>
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <Form className="admin-form" onSubmit={props.onSave}>
          {props.notices.map((notice) => (
            <Message key={notice} kind="info">
              {notice}
            </Message>
          ))}
          <OptionalMessage message={props.message} />
          <fieldset className="form-fieldset">
            <legend className="form-field__label">{texts.legend}</legend>
            {props.items.length === 0 ? (
              <>
                <p>{texts.emptyMessage}</p>
                <p>
                  <Link to={texts.listLink.to}>{texts.listLink.label}</Link>
                </p>
              </>
            ) : (
              props.items.map((item) => (
                <CheckboxField
                  key={item.id}
                  label={item.label}
                  name={`${texts.checkboxNamePrefix}${item.id}`}
                  checked={item.checked}
                  onChange={(e) => props.onChange(item.id, e.target.checked)}
                />
              ))
            )}
          </fieldset>
          <div>
            <SaveButton saving={props.saving} disabled={!props.canSave} />
          </div>
        </Form>
      )}
    </section>
  );
}
