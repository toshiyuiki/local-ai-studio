import type { ReactNode } from 'react';
import { Link } from 'react-router';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import Message from '../../../components/ui/Message';
import ArchiveSectionView, { type ArchiveSectionProps } from '../ArchiveSectionView';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import NameDescriptionSectionView, {
  type NameDescriptionSectionProps,
} from '../NameDescriptionSectionView';

export type KnowledgeBaseDetailViewProps = {
  /** 取得中・エラー・見つからないときの表示（読み込めたときは null） */
  status: LoadStatus | null;
  onReload: () => void;
  /** 基本の情報の区画（名称・説明。共通の NameDescriptionSectionView） */
  basic: NameDescriptionSectionProps | null;
  /** アーカイブの区画（共通の ArchiveSectionView） */
  archive: ArchiveSectionProps | null;
  /** 「文書」の区画（基本の情報とアーカイブの間に置く。Page が組み立てて渡す） */
  documentsSection?: ReactNode;
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

// ナレッジの詳細・変更・文書・アーカイブの表示（/admin/knowledge-bases/:knowledgeBaseId）
export default function KnowledgeBaseDetailView(props: KnowledgeBaseDetailViewProps) {
  return (
    <section>
      <p>
        <Link to="/admin/knowledge-bases">ナレッジの一覧へ戻る</Link>
      </p>
      <h1>ナレッジの詳細</h1>
      {props.status ? (
        <LoadStatusView
          status={props.status}
          onReload={props.onReload}
          notFound={{
            message: 'ナレッジが見つかりません',
            linkTo: '/admin/knowledge-bases',
            linkLabel: 'ナレッジの一覧へ',
          }}
        />
      ) : (
        <>
          {props.archive?.archived && (
            <Message kind="info">このナレッジはアーカイブされています</Message>
          )}
          {props.basic && (
            <NameDescriptionSectionView headingId="knowledge-base-basic-heading" {...props.basic} />
          )}
          {props.documentsSection}
          {props.archive && (
            <ArchiveSectionView headingId="knowledge-base-archive-heading" {...props.archive} />
          )}
        </>
      )}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
