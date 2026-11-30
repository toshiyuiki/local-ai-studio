import Button from '../../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../components/ui/ConfirmDialog';
import ImagePreviewDialog from '../../../components/ui/ImagePreviewDialog';
import ImageThumbnailButton from '../../../components/ui/ImageThumbnailButton';
import OptionalMessage from '../../../components/ui/OptionalMessage';
import StatusText from '../../../components/ui/StatusText';
import type { FormMessage } from '../formMessage';
import type { LoadStatus } from '../loadStatus';
import LoadStatusView from '../LoadStatusView';
import type { LibraryImageItem } from './libraryImages';

/** 元の画像を大きく表示するダイアログ */
export type LibraryImagePreviewProps = {
  name: string;
  /** 元の画像のアドレス */
  src: string;
  onClose: () => void;
};

export type LibraryImagesSectionViewProps = {
  /** 画像の一覧の取得中・エラーの表示（読み込めたときは null） */
  status: LoadStatus | null;
  /** 一覧の上の件数（「24 枚（待機中 3・処理中 1・エラー 0）」） */
  summary: string;
  items: readonly LibraryImageItem[];
  /** 一覧の上に出すメッセージ（登録・削除・やり直しの結果） */
  message: FormMessage | null;
  /** やり直しを送っている間か（「やり直す」を押せなくする） */
  retrying: boolean;
  onReload: () => void;
  /** 「画像を追加」を押したとき */
  onAdd: () => void;
  onDelete: (imageId: number) => void;
  onRetry: (imageId: number) => void;
  /** サムネイルを押したとき（元の画像を大きく表示する） */
  onPreview: (imageId: number) => void;
  /** 元の画像のダイアログ（出さないときは null） */
  preview: LibraryImagePreviewProps | null;
  /** 確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

function ImageItemView({
  item,
  props,
}: {
  item: LibraryImageItem;
  props: LibraryImagesSectionViewProps;
}) {
  return (
    <li className="library-image">
      {item.thumbnailUrl ? (
        <ImageThumbnailButton
          name={item.name}
          src={item.thumbnailUrl}
          onClick={() => props.onPreview(item.id)}
          className="library-image__thumbnail-button"
          imageClassName="library-image__thumbnail"
        />
      ) : (
        <div className="library-image__placeholder">{item.statusText}</div>
      )}
      <div className="library-image__name" title={item.name}>
        {item.name}
      </div>
      <div className="library-image__size">{item.sizeText}</div>
      {item.statusText && (
        <div className="library-image__status">
          <StatusText tone={item.statusTone}>{item.statusText}</StatusText>
          {item.errorMessage && <div className="form-note">{item.errorMessage}</div>}
        </div>
      )}
      <div className="library-image__actions">
        <Button
          variant="danger"
          onClick={() => props.onDelete(item.id)}
          aria-label={`${item.name}を削除`}
          icon="delete"
        >
          削除
        </Button>
        {item.canRetry && (
          <Button
            onClick={() => props.onRetry(item.id)}
            disabled={props.retrying}
            aria-label={`${item.name}をやり直す`}
          >
            やり直す
          </Button>
        )}
      </div>
    </li>
  );
}

function PreviewDialog(props: LibraryImagePreviewProps) {
  return (
    <ImagePreviewDialog title={props.name} onClose={props.onClose}>
      <img className="library-image-preview" src={props.src} alt={props.name} />
    </ImagePreviewDialog>
  );
}

// 画像ライブラリの詳細の「画像」の区画の表示（サムネイルのグリッドと、画像の追加のボタン）
export default function LibraryImagesSectionView(props: LibraryImagesSectionViewProps) {
  return (
    <section className="admin-section" aria-labelledby="library-images-heading">
      <h2 id="library-images-heading">画像</h2>
      <div className="page-actions">
        <Button variant="primary" onClick={props.onAdd} icon="add">
          画像を追加
        </Button>
      </div>
      <OptionalMessage message={props.message} />
      {props.status ? (
        <LoadStatusView status={props.status} onReload={props.onReload} />
      ) : (
        <>
          <p className="library-images__summary">{props.summary}</p>
          {props.items.length === 0 ? (
            <p>画像がありません</p>
          ) : (
            <ul className="library-images" aria-label="画像の一覧">
              {props.items.map((item) => (
                <ImageItemView key={item.id} item={item} props={props} />
              ))}
            </ul>
          )}
        </>
      )}
      {props.preview && <PreviewDialog {...props.preview} />}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
