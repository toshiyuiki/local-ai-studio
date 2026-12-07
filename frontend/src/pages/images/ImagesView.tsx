import ImageGenerationFormView, {
  type ImageGenerationFormViewProps,
} from './ImageGenerationFormView';
import ImageGenerationListView, {
  type ImageGenerationListViewProps,
} from './ImageGenerationListView';

export type ImagesViewProps = {
  /** 見出し（「画像生成」） */
  title: string;
  /** 入力欄（使える画像生成モデルがないときは null） */
  form: ImageGenerationFormViewProps | null;
  /** 入力欄を出せないときに、入力欄の場所に出す文言 */
  formUnavailableMessage: string;
  list: ImageGenerationListViewProps;
};

// 画像生成の画面の表示（14_screen_image.md の「3.」）。上に入力欄、下に生成の一覧（新しい順）
export default function ImagesView(props: ImagesViewProps) {
  return (
    <div className="feature-page">
      <h1>{props.title}</h1>
      {props.form ? (
        <ImageGenerationFormView {...props.form} />
      ) : (
        <p className="feature-page__unavailable">{props.formUnavailableMessage}</p>
      )}
      <ImageGenerationListView {...props.list} />
    </div>
  );
}
