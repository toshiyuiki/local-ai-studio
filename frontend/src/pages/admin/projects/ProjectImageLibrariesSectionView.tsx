import { Link } from 'react-router';
import CheckboxField from '../../../components/ui/CheckboxField';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';

/** 画像ライブラリのチェックボックス 1つ分 */
export type ImageLibraryCheckbox = {
  id: number;
  /** 「キャラクター資料」「古い資料（アーカイブ済み）」 */
  label: string;
  checked: boolean;
};

export type ProjectImageLibrariesSectionViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 区画の上に出す注意（画像検索が無効） */
  notices: readonly string[];
  imageLibraries: readonly ImageLibraryCheckbox[];
  /** 「保存する」を押せるか（変えたものがあり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onReload: () => void;
  onChange: (id: number, checked: boolean) => void;
  onSave: () => void;
};

// プロジェクトの詳細の「利用できる画像ライブラリ」の区画の表示
export default function ProjectImageLibrariesSectionView(
  props: ProjectImageLibrariesSectionViewProps,
) {
  return (
    <section className="admin-section" aria-labelledby="project-image-libraries-heading">
      <h2 id="project-image-libraries-heading">利用できる画像ライブラリ</h2>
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
            <legend className="form-field__label">割り当てる画像ライブラリ</legend>
            {props.imageLibraries.length === 0 ? (
              <>
                <p>画像ライブラリがありません</p>
                <p>
                  <Link to="/admin/image-libraries">画像ライブラリの一覧へ</Link>
                </p>
              </>
            ) : (
              props.imageLibraries.map((library) => (
                <CheckboxField
                  key={library.id}
                  label={library.label}
                  name={`image_library_${library.id}`}
                  checked={library.checked}
                  onChange={(e) => props.onChange(library.id, e.target.checked)}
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
