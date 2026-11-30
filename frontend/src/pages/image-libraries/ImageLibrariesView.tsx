import ImagePreviewDialog from '../../components/ui/ImagePreviewDialog';
import ImageThumbnailButton from '../../components/ui/ImageThumbnailButton';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import SelectField, { type SelectOption } from '../../components/ui/SelectField';
import type { ProjectLibraryImageItem, LibraryImagesLoadStatus } from './imageLibrariesModel';

/** ライブラリの選択の区画 */
export type ImageLibrarySelectProps = {
  /** 画像ライブラリの選択肢（値は ID の文字列） */
  options: readonly SelectOption[];
  /** 選んでいるライブラリ（選んでいなければ ''） */
  value: string;
  onChange: (value: string) => void;
  /** 選んだライブラリの説明（ないとき・選んでいないときは null） */
  description: string | null;
};

/** 画像の一覧の区画 */
export type LibraryImagesProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: LibraryImagesLoadStatus | null;
  /** 一覧の上の件数（「45 枚」） */
  countText: string;
  /** 画像（登録した順） */
  items: readonly ProjectLibraryImageItem[];
  /** 画像がないときの文言 */
  emptyMessage: string;
  /** 「再読み込み」を押したとき */
  onReload: () => void;
  /** サムネイルを押したとき（元の画像を大きく表示する） */
  onPreview: (imageId: number) => void;
};

/** 元の画像を大きく表示するダイアログ */
export type ProjectLibraryImagePreviewProps = {
  /** ファイル名 */
  name: string;
  /** 「1200×1600」 */
  sizeText: string;
  /** 元の画像のアドレス */
  originalUrl: string;
  onClose: () => void;
};

export type ImageLibrariesViewProps = {
  /** 見出し（「画像ライブラリ」） */
  title: string;
  /** ライブラリの選択（使える画像ライブラリがないときは null） */
  library: ImageLibrarySelectProps | null;
  /** 使える画像ライブラリがないときの文言 */
  noLibraryMessage: string;
  /** 画像の一覧（ライブラリを選んでいないときは null） */
  images: LibraryImagesProps | null;
  /** 元の画像のダイアログ（出さないときは null） */
  preview: ProjectLibraryImagePreviewProps | null;
};

function LibrarySelectView(props: ImageLibrarySelectProps) {
  return (
    <section className="image-libraries__library" aria-label="ライブラリ">
      <SelectField
        label="画像ライブラリ"
        options={props.options}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.description && <p className="image-libraries__description">{props.description}</p>}
    </section>
  );
}

// 件数・グリッド・画像の1枚分のクラスは、管理画面の画像の一覧（.library-images・.library-image）と共通
function ImageItemView({
  item,
  onPreview,
}: {
  item: ProjectLibraryImageItem;
  onPreview: (imageId: number) => void;
}) {
  return (
    <li className="library-image">
      <ImageThumbnailButton
        name={item.name}
        src={item.thumbnailUrl}
        onClick={() => onPreview(item.id)}
        className="library-image__thumbnail-button"
        imageClassName="library-image__thumbnail"
      />
      <div className="library-image__name" title={item.name}>
        {item.name}
      </div>
    </li>
  );
}

function ImagesView(props: LibraryImagesProps) {
  const { status } = props;
  return (
    <section className="image-libraries__images">
      {status?.kind === 'loading' && <LoadingText />}
      {(status?.kind === 'unavailable' || status?.kind === 'forbidden') && (
        <Message kind="error">{status.message}</Message>
      )}
      {status?.kind === 'error' && (
        <ReloadableError message={status.message} onReload={props.onReload} />
      )}
      {status === null && (
        <>
          <p className="library-images__summary">{props.countText}</p>
          {props.items.length === 0 ? (
            <p>{props.emptyMessage}</p>
          ) : (
            <ul className="library-images" aria-label="画像の一覧">
              {props.items.map((item) => (
                <ImageItemView key={item.id} item={item} onPreview={props.onPreview} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// 元の画像のダイアログ（見出しに名前、画像の下に大きさ）
function PreviewDialog(props: ProjectLibraryImagePreviewProps) {
  return (
    <ImagePreviewDialog title={props.name} onClose={props.onClose}>
      <figure className="image-libraries-preview">
        <img className="image-libraries-preview__image" src={props.originalUrl} alt={props.name} />
        <figcaption>{props.sizeText}</figcaption>
      </figure>
    </ImagePreviewDialog>
  );
}

// 画像ライブラリの画面の表示（16_screen_image_search.md の「8.」）。上にライブラリの選択、下に画像の一覧。
// 見るだけの画面なので、登録・削除などの操作は出さない
export default function ImageLibrariesView(props: ImageLibrariesViewProps) {
  return (
    <div className="image-libraries">
      <h1>{props.title}</h1>
      {props.library ? (
        <LibrarySelectView {...props.library} />
      ) : (
        <p className="image-libraries__unavailable">{props.noLibraryMessage}</p>
      )}
      {props.images && <ImagesView {...props.images} />}
      {props.preview && <PreviewDialog {...props.preview} />}
    </div>
  );
}
