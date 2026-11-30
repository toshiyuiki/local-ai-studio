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
import { IMAGE_LIBRARIES_PATH } from './imageLibraryForm';

export type ImageLibraryDetailViewProps = {
  /** 取得中・エラー・見つからないときの表示（読み込めたときは null） */
  status: LoadStatus | null;
  onReload: () => void;
  /** 基本の情報の区画（名称・説明。共通の NameDescriptionSectionView） */
  basic: NameDescriptionSectionProps | null;
  /** アーカイブの区画（共通の ArchiveSectionView） */
  archive: ArchiveSectionProps | null;
  /** 「画像」の区画（基本の情報とアーカイブの間に置く。Page が組み立てて渡す） */
  imagesSection?: ReactNode;
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

// 画像ライブラリの詳細・変更・画像・アーカイブの表示（/admin/image-libraries/:libraryId）
export default function ImageLibraryDetailView(props: ImageLibraryDetailViewProps) {
  return (
    <section>
      <p>
        <Link to={IMAGE_LIBRARIES_PATH}>画像ライブラリの一覧へ戻る</Link>
      </p>
      <h1>画像ライブラリの詳細</h1>
      {props.status ? (
        <LoadStatusView
          status={props.status}
          onReload={props.onReload}
          notFound={{
            message: '画像ライブラリが見つかりません',
            linkTo: IMAGE_LIBRARIES_PATH,
            linkLabel: '画像ライブラリの一覧へ',
          }}
        />
      ) : (
        <>
          {props.archive?.archived && (
            <Message kind="info">この画像ライブラリはアーカイブされています</Message>
          )}
          {props.basic && (
            <NameDescriptionSectionView headingId="image-library-basic-heading" {...props.basic} />
          )}
          {props.imagesSection}
          {props.archive && (
            <ArchiveSectionView headingId="image-library-archive-heading" {...props.archive} />
          )}
        </>
      )}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
