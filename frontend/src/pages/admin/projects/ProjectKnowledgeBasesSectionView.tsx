import { Link } from 'react-router';
import CheckboxField from '../../../components/ui/CheckboxField';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** ナレッジのチェックボックス 1つ分 */
export type KnowledgeBaseCheckbox = {
  id: number;
  /** 「社内規程」「古い規程（アーカイブ済み）」 */
  label: string;
  checked: boolean;
};

export type ProjectKnowledgeBasesSectionViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 区画の上に出す注意（RAG が無効） */
  notices: readonly string[];
  knowledgeBases: readonly KnowledgeBaseCheckbox[];
  /** 「保存する」を押せるか（変えたものがあり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onReload: () => void;
  onChange: (id: number, checked: boolean) => void;
  onSave: () => void;
};

// プロジェクトの詳細の「利用できるナレッジ」の区画の表示
export default function ProjectKnowledgeBasesSectionView(
  props: ProjectKnowledgeBasesSectionViewProps,
) {
  return (
    <section className="admin-section" aria-labelledby="project-knowledge-bases-heading">
      <h2 id="project-knowledge-bases-heading">利用できるナレッジ</h2>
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
            <legend className="form-field__label">割り当てるナレッジ</legend>
            {props.knowledgeBases.length === 0 ? (
              <>
                <p>ナレッジがありません</p>
                <p>
                  <Link to="/admin/knowledge-bases">ナレッジの一覧へ</Link>
                </p>
              </>
            ) : (
              props.knowledgeBases.map((kb) => (
                <CheckboxField
                  key={kb.id}
                  label={kb.label}
                  name={`knowledge_base_${kb.id}`}
                  checked={kb.checked}
                  onChange={(e) => props.onChange(kb.id, e.target.checked)}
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
