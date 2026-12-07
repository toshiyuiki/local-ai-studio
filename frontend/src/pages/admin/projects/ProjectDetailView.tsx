import type { ReactNode } from 'react';
import { Link } from 'react-router';
import Button from '../../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import Form from '../../../components/ui/Form';
import Message from '../../../components/ui/Message';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import SaveButton from '../../../components/ui/SaveButton';
import Table, { type TableColumn } from '../../../components/ui/Table';
import TextAreaField from '../../../components/ui/TextAreaField';
import TextField from '../../../components/ui/TextField';
import type { FeatureKey } from '../../../services/projects/types';
import ArchiveSectionView, { type ArchiveSectionProps } from '../ArchiveSectionView';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import FeatureCheckboxesView, { type FeatureCheckbox } from './FeatureCheckboxesView';
import type { ProjectFormField } from './ProjectCreateDialogView';

/** メンバーの行 */
export type ProjectMemberRow = {
  userId: number;
  displayName: string;
  loginId: string;
  /** 「管理者」「一般」 */
  role: string;
  /** 「有効」「無効」 */
  status: string;
  /** 追加した日時（「2026-11-13 10:00」の形） */
  joinedAt: string;
};

/** 基本の情報の区画 */
export type ProjectBasicSectionProps = {
  name: string;
  description: string;
  features: readonly FeatureCheckbox[];
  fieldErrors: Partial<Record<ProjectFormField, string>>;
  /** 「保存する」を押せるか（変えた項目があり、送信中でない） */
  canSave: boolean;
  saving: boolean;
  message: FormMessage | null;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onFeatureChange: (key: FeatureKey, value: boolean) => void;
  onSave: () => void;
};

/** アーカイブの区画（管理画面で共通） */
export type ProjectArchiveSectionProps = ArchiveSectionProps;

/** メンバーの区画 */
export type ProjectMembersSectionProps = {
  /** メンバーの一覧の取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  rows: readonly ProjectMemberRow[];
  message: FormMessage | null;
  onReload: () => void;
  onAdd: () => void;
  onRemove: (userId: number) => void;
};

export type ProjectDetailViewProps = {
  /** 取得中・エラー・見つからないときの表示（読み込めたときは null） */
  status: LoadStatus | null;
  onReload: () => void;
  basic: ProjectBasicSectionProps | null;
  archive: ProjectArchiveSectionProps | null;
  members: ProjectMembersSectionProps | null;
  /** 「利用できる LLM」の区画（メンバーの次に置く。Page が組み立てて渡す） */
  llmModelsSection?: ReactNode;
  /** 「利用できるナレッジ」の区画（「利用できる LLM」の次に置く。Page が組み立てて渡す） */
  knowledgeBasesSection?: ReactNode;
  /** 「利用できる画像生成モデル」の区画（「利用できるナレッジ」の次に置く。Page が組み立てて渡す） */
  imageModelsSection?: ReactNode;
  /** 「利用できる LoRA」の区画（「利用できる画像生成モデル」の次に置く。Page が組み立てて渡す） */
  lorasSection?: ReactNode;
  /** 「利用できる画像ライブラリ」の区画（「利用できる LoRA」とアーカイブの間に置く。Page が組み立てて渡す） */
  imageLibrariesSection?: ReactNode;
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

function BasicSection(props: ProjectBasicSectionProps) {
  return (
    <section className="admin-section" aria-labelledby="project-basic-heading">
      <h2 id="project-basic-heading">基本の情報</h2>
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
        <FeatureCheckboxesView features={props.features} onChange={props.onFeatureChange} />
        <div>
          <SaveButton saving={props.saving} disabled={!props.canSave} />
        </div>
      </Form>
    </section>
  );
}

function MembersSection(props: ProjectMembersSectionProps) {
  const columns: readonly TableColumn<ProjectMemberRow>[] = [
    { key: 'displayName', header: '表示名', render: (row) => row.displayName },
    { key: 'loginId', header: 'ログイン ID', render: (row) => row.loginId },
    { key: 'role', header: 'ロール', render: (row) => row.role },
    { key: 'status', header: '状態', render: (row) => row.status },
    { key: 'joinedAt', header: '追加した日時', render: (row) => row.joinedAt },
    {
      key: 'actions',
      header: '操作',
      render: (row) => (
        <Button
          variant="danger"
          onClick={() => props.onRemove(row.userId)}
          aria-label={`${row.displayName}を外す`}
        >
          外す
        </Button>
      ),
    },
  ];
  return (
    <section className="admin-section" aria-labelledby="project-members-heading">
      <h2 id="project-members-heading">メンバー</h2>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} disabled={props.status !== null} icon="add">
          メンバーを追加
        </Button>
      </div>
      <OptionalMessage message={props.message} />
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        // 表がカードの幅に収まらないときは、表だけを横にスクロールする（11_screen_user_project.md の「12.」）
        <div className="project-detail__table-scroll">
          <Table
            label="メンバー"
            columns={columns}
            rows={props.rows}
            rowKey={(row) => row.userId}
            emptyMessage="メンバーがいません"
          />
        </div>
      )}
    </section>
  );
}

// プロジェクトの詳細・変更・メンバー・利用できる LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ・アーカイブの表示（/admin/projects/:projectId）
export default function ProjectDetailView(props: ProjectDetailViewProps) {
  return (
    <section>
      <p>
        <Link to="/admin/projects">プロジェクトの一覧へ戻る</Link>
      </p>
      <h1>プロジェクトの詳細</h1>
      {props.status ? (
        <LoadStatusView
          status={props.status}
          onReload={props.onReload}
          notFound={{
            message: 'プロジェクトが見つかりません',
            linkTo: '/admin/projects',
            linkLabel: 'プロジェクトの一覧へ',
          }}
        />
      ) : (
        <>
          {props.archive?.archived && (
            <Message kind="info">このプロジェクトはアーカイブされています</Message>
          )}
          {/* 区画をカードにして 2 列に並べる（11_screen_user_project.md の「12.」）。
              順番：基本の情報・メンバー・利用できる LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ・アーカイブ */}
          <div className="project-detail__grid">
            {props.basic && <BasicSection {...props.basic} />}
            {props.members && <MembersSection {...props.members} />}
            {props.llmModelsSection}
            {props.knowledgeBasesSection}
            {props.imageModelsSection}
            {props.lorasSection}
            {props.imageLibrariesSection}
            {props.archive && (
              <ArchiveSectionView headingId="project-archive-heading" {...props.archive} />
            )}
          </div>
        </>
      )}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
