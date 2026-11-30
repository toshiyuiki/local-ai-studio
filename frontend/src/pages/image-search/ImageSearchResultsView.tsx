import ImagePreviewDialog from '../../components/ui/ImagePreviewDialog';
import ImageThumbnailButton from '../../components/ui/ImageThumbnailButton';
import type { ImageSearchResultItem, ResultSummary } from './imageSearchModel';

export type ImageSearchResultsViewProps = {
  /** 結果の上に出す件数（「24 枚から探しました」など） */
  summary: ResultSummary;
  /** 結果（近い順） */
  items: readonly ImageSearchResultItem[];
  /** 結果がないときの文言（結果があるときは null） */
  emptyMessage: string | null;
  /** サムネイルを押したとき（元の画像を大きく表示する） */
  onPreview: (imageId: number) => void;
};

/** 元の画像を大きく表示するダイアログ（問い合わせの画像と並べる） */
export type ImageSearchPreviewProps = {
  /** 結果の画像のファイル名 */
  name: string;
  /** 結果の元の画像のアドレス */
  originalUrl: string;
  /** 問い合わせの画像のアドレス（選んだ画像のプレビュー） */
  queryUrl: string;
  onClose: () => void;
};

function ResultItemView({
  item,
  onPreview,
}: {
  item: ImageSearchResultItem;
  onPreview: (imageId: number) => void;
}) {
  const className = item.isNearDuplicate
    ? 'image-search-result image-search-result--near-duplicate'
    : 'image-search-result';
  return (
    <li className={className}>
      <ImageThumbnailButton
        name={item.name}
        src={item.thumbnailUrl}
        onClick={() => onPreview(item.id)}
        className="image-search-result__thumbnail-button"
        imageClassName="image-search-result__thumbnail"
      />
      <div className="image-search-result__header">
        <span className="image-search-result__rank">{item.rank} 位</span>
        <span className="image-search-result__score">スコア {item.score}</span>
        {item.isNearDuplicate && <span className="image-search-result__badge">ほぼ同じ</span>}
      </div>
      <div className="image-search-result__name" title={item.name}>
        {item.name}
      </div>
    </li>
  );
}

// 画像検索の結果の表示（件数とサムネイルのグリッド）
export default function ImageSearchResultsView(props: ImageSearchResultsViewProps) {
  return (
    <section className="image-search__results" aria-labelledby="image-search-results-heading">
      <h2 id="image-search-results-heading" className="image-search__results-title">
        結果
      </h2>
      <p className="image-search__summary">
        {props.summary.searched}
        {props.summary.nearDuplicates && (
          <span className="image-search__near-duplicates">{props.summary.nearDuplicates}</span>
        )}
      </p>
      {props.emptyMessage ? (
        <p>{props.emptyMessage}</p>
      ) : (
        <ol className="image-search-results" aria-label="検索の結果">
          {props.items.map((item) => (
            <ResultItemView key={item.id} item={item} onPreview={props.onPreview} />
          ))}
        </ol>
      )}
    </section>
  );
}

// 元の画像のダイアログ（左に問い合わせの画像、右に結果の画像）
export function ImageSearchPreviewDialog(props: ImageSearchPreviewProps) {
  return (
    <ImagePreviewDialog title={props.name} onClose={props.onClose}>
      <div className="image-search-preview">
        <figure>
          <img className="image-search-preview__image" src={props.queryUrl} alt="検索した画像" />
          <figcaption>検索した画像</figcaption>
        </figure>
        <figure>
          <img className="image-search-preview__image" src={props.originalUrl} alt={props.name} />
          <figcaption>{props.name}</figcaption>
        </figure>
      </div>
    </ImagePreviewDialog>
  );
}
