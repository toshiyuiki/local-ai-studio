import CheckboxField from '../../../components/ui/CheckboxField';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** LLM のチェックボックス 1つ分 */
export type LlmModelCheckbox = {
  name: string;
  /** 「gemma3:270m」「old:1b（Ollama にありません）」 */
  label: string;
  checked: boolean;
};

export type ProjectLlmModelsSectionViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 区画の上に出す注意（チャットと RAG が無効、Ollama に接続できない） */
  notices: readonly string[];
  models: readonly LlmModelCheckbox[];
  /** 「保存する」を押せるか（変えたものがあり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onReload: () => void;
  onChange: (name: string, checked: boolean) => void;
  onSave: () => void;
};

// プロジェクトの詳細の「利用できる LLM」の区画の表示
export default function ProjectLlmModelsSectionView(props: ProjectLlmModelsSectionViewProps) {
  return (
    <section className="admin-section" aria-labelledby="project-llm-models-heading">
      <h2 id="project-llm-models-heading">利用できる LLM</h2>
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
            <legend className="form-field__label">許可する LLM</legend>
            {props.models.length === 0 ? (
              <p>LLM がありません</p>
            ) : (
              props.models.map((model) => (
                <CheckboxField
                  key={model.name}
                  label={model.label}
                  name={`llm_${model.name}`}
                  checked={model.checked}
                  onChange={(e) => props.onChange(model.name, e.target.checked)}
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
