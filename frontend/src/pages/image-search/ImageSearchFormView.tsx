import Button from '../../components/ui/Button';
import FieldErrorText from '../../components/ui/FieldErrorText';
import FileDropZone from '../../components/ui/FileDropZone';
import FileInput from '../../components/ui/FileInput';
import Form from '../../components/ui/Form';
import SelectField, { type SelectOption } from '../../components/ui/SelectField';
import type { ImageSearchMode } from '../../services/imageSearch/types';
import type { ImageSearchModeOption } from './imageSearchModel';

/** 問い合わせの画像の欄 */
export type ImageSearchImageFieldProps = {
  /** ファイルを選ぶ欄の accept の値（「.jpg,.jpeg,.png,.webp」） */
  accept: string;
  /** 選んだ画像のプレビューのアドレス（選んでいない・確認に通らないときは null） */
  previewUrl: string | null;
  /** 選んだ画像のファイル名（選んでいないときは null） */
  name: string | null;
  /** 画像の欄の下に出すエラー（形式・大きさ・読み込めない。なければ null） */
  error: string | null;
  /** ファイルを選んだ・ドロップしたとき（先頭の 1枚を使う） */
  onFilesSelected: (files: File[]) => void;
};

export type ImageSearchFormViewProps = {
  /** 画像ライブラリの選択肢（値は ID の文字列） */
  libraryOptions: readonly SelectOption[];
  /** 選んでいるライブラリ（選んでいなければ ''） */
  libraryValue: string;
  onLibraryChange: (value: string) => void;
  /** 検索の種類の選択肢 */
  modeOptions: readonly ImageSearchModeOption[];
  mode: ImageSearchMode;
  onModeChange: (mode: ImageSearchMode) => void;
  image: ImageSearchImageFieldProps;
  /** 「検索する」を押せるか（ライブラリと画像を選んでいて、検索中でない） */
  canSearch: boolean;
  /** 検索中か（ボタンを「検索しています…」にする） */
  searching: boolean;
  onSubmit: () => void;
};

const IMAGE_INPUT_ID = 'image-search-image';
const IMAGE_ERROR_ID = 'image-search-image-error';

function ImageField(props: ImageSearchImageFieldProps) {
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={IMAGE_INPUT_ID}>
        画像（JPEG・PNG・WebP、10MB まで）
      </label>
      <FileInput
        id={IMAGE_INPUT_ID}
        accept={props.accept}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? IMAGE_ERROR_ID : undefined}
        onFilesSelected={props.onFilesSelected}
      />
      <FileDropZone testId="image-search-drop-zone" onFilesSelected={props.onFilesSelected}>
        ここに画像をドラッグ＆ドロップしても選べます
      </FileDropZone>
      <FieldErrorText id={IMAGE_ERROR_ID} error={props.error} />
      {props.previewUrl && (
        <figure className="image-search__query">
          <img
            className="image-search__query-image"
            src={props.previewUrl}
            alt={`選んだ画像：${props.name ?? ''}`}
          />
          {props.name && <figcaption title={props.name}>{props.name}</figcaption>}
        </figure>
      )}
    </div>
  );
}

// 画像検索の条件の表示（ライブラリ・検索の種類・画像・「検索する」）
export default function ImageSearchFormView(props: ImageSearchFormViewProps) {
  return (
    <section className="image-search__form" aria-label="検索の条件">
      <Form onSubmit={props.onSubmit}>
        <SelectField
          label="画像ライブラリ"
          options={props.libraryOptions}
          value={props.libraryValue}
          onChange={(e) => props.onLibraryChange(e.target.value)}
        />
        {/* 検索中は種類を切り替えられない（同時に 2 つの検索を送らないため。16 の「4.」）。
            disabled にすると、矢印キーで切り替えたときにフォーカスが外れるので、aria-disabled と見た目だけにし、
            切り替えは Presenter が止める */}
        <fieldset
          className={props.searching ? 'form-fieldset form-fieldset--disabled' : 'form-fieldset'}
          aria-disabled={props.searching || undefined}
        >
          <legend className="form-field__label">検索の種類</legend>
          {props.modeOptions.map((option) => (
            <div key={option.value} className="image-search__mode">
              <label>
                <input
                  type="radio"
                  name="image-search-mode"
                  value={option.value}
                  checked={props.mode === option.value}
                  aria-disabled={props.searching || undefined}
                  onChange={() => props.onModeChange(option.value)}
                />
                {option.label}
              </label>
              <p className="form-note">{option.description}</p>
            </div>
          ))}
        </fieldset>
        <ImageField {...props.image} />
        <div className="image-search__actions">
          <Button type="submit" variant="primary" disabled={!props.canSearch || props.searching}>
            {props.searching ? '検索しています…' : '検索する'}
          </Button>
        </div>
      </Form>
    </section>
  );
}
