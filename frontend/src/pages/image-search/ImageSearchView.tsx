import Message from '../../components/ui/Message';
import ImageSearchFormView, { type ImageSearchFormViewProps } from './ImageSearchFormView';
import ImageSearchResultsView, {
  ImageSearchPreviewDialog,
  type ImageSearchPreviewProps,
  type ImageSearchResultsViewProps,
} from './ImageSearchResultsView';

export type ImageSearchViewProps = {
  /** 見出し（「画像検索」） */
  title: string;
  /** 条件（使える画像ライブラリがないときは null） */
  form: ImageSearchFormViewProps | null;
  /** 条件を出せないときに、条件の場所に出す文言 */
  formUnavailableMessage: string;
  /** 検索のエラー（なければ null） */
  searchError: string | null;
  /** 結果（検索していない・結果を消したときは null） */
  results: ImageSearchResultsViewProps | null;
  /** 元の画像のダイアログ（出さないときは null） */
  preview: ImageSearchPreviewProps | null;
};

// 画像検索の画面の表示（16_screen_image_search.md の「4.」）。上に条件、下に結果
export default function ImageSearchView(props: ImageSearchViewProps) {
  return (
    <div className="feature-page">
      <h1>{props.title}</h1>
      {props.form ? (
        <ImageSearchFormView {...props.form} />
      ) : (
        <p className="image-search__unavailable">{props.formUnavailableMessage}</p>
      )}
      {props.searchError && <Message kind="error">{props.searchError}</Message>}
      {props.results && <ImageSearchResultsView {...props.results} />}
      {props.preview && <ImageSearchPreviewDialog {...props.preview} />}
    </div>
  );
}
