export type ImageThumbnailButtonProps = {
  /** 画像のファイル名（画像の代わりの文字と、ボタンの読み上げ名「○○を大きく表示」に使う） */
  name: string;
  /** サムネイルのアドレス */
  src: string;
  /** 押したとき（元の画像を大きく表示する） */
  onClick: () => void;
  /**
   * ボタンのクラス。CSS は 3 つの画面で共通にしてあるが、クラス名を変えない（画面ごとの CSS・テストが
   * 名前で探している）ため、呼び出し側が今のクラス名（library-image__thumbnail-button など）を渡す
   */
  className: string;
  /** 画像のクラス（className と同じ理由で、呼び出し側が渡す） */
  imageClassName: string;
};

// サムネイルのボタン（押すと元の画像を大きく表示する。画像ライブラリの管理画面・画像ライブラリの画面・画像検索の結果で共通）。
// サムネイルは画面に入るまで読み込まない（loading="lazy"）
export default function ImageThumbnailButton({
  name,
  src,
  onClick,
  className,
  imageClassName,
}: ImageThumbnailButtonProps) {
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      aria-label={`${name}を大きく表示`}
    >
      <img className={imageClassName} src={src} alt={name} loading="lazy" />
    </button>
  );
}
