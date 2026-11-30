import CheckboxField from '../../../components/ui/CheckboxField';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import type { ImageAllowanceTexts } from './projectImageAllowances';

/** チェックボックス 1つ分 */
export type ImageAllowanceCheckbox = {
  name: string;
  /** 「v1-5.safetensors」「old.safetensors（ComfyUI にありません）」 */
  label: string;
  checked: boolean;
};

export type ProjectImageAllowanceSectionViewProps = {
  /** 区画の文言（画像生成モデルか LoRA か） */
  texts: ImageAllowanceTexts;
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 区画の上に出す注意（画像生成が無効、ComfyUI に接続できない） */
  notices: readonly string[];
  items: readonly ImageAllowanceCheckbox[];
  /** 「保存する」を押せるか（変えたものがあり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onReload: () => void;
  onChange: (name: string, checked: boolean) => void;
  onSave: () => void;
};

// プロジェクトの詳細の「利用できる画像生成モデル」「利用できる LoRA」の区画の表示
export default function ProjectImageAllowanceSectionView(
  props: ProjectImageAllowanceSectionViewProps,
) {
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
              <p>{texts.emptyMessage}</p>
            ) : (
              props.items.map((item) => (
                <CheckboxField
                  key={item.name}
                  label={item.label}
                  name={`${texts.checkboxNamePrefix}${item.name}`}
                  checked={item.checked}
                  onChange={(e) => props.onChange(item.name, e.target.checked)}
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
