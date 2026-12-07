import GenerationListView, {
  type GenerationListViewProps,
} from '../../components/generations/GenerationListView';
import type { GenerationItem } from './imageGenerationList';

export type ImageGenerationListViewProps = GenerationListViewProps<GenerationItem>;

// 画像生成の生成の一覧の表示（14_screen_image.md の「3.」の「生成の一覧」）。
// 共通の表示（components/generations/GenerationListView.tsx）に、画像の並び・プロンプト・設定の要約を渡す
export default function ImageGenerationListView(props: ImageGenerationListViewProps) {
  return (
    <GenerationListView
      {...props}
      renderBody={(item) => (
        <>
          {item.images.length > 0 && (
            <div className="image-generation__images">
              {item.images.map((image) => (
                <a key={image.id} href={image.src} target="_blank" rel="noopener noreferrer">
                  <img
                    className="image-generation__image"
                    src={image.src}
                    alt={image.alt}
                    loading="lazy"
                  />
                </a>
              ))}
            </div>
          )}
          <p className="generation__text">{item.prompt}</p>
          <p className="generation__summary">{item.summary}</p>
        </>
      )}
    />
  );
}
