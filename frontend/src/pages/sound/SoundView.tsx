import SoundFormView, { type SoundFormViewProps } from './SoundFormView';
import SoundGenerationListView, {
  type SoundGenerationListViewProps,
} from './SoundGenerationListView';
import type { SoundLicenseNotice } from './soundLicense';

export type SoundViewProps = {
  /** 見出し（「効果音」） */
  title: string;
  form: SoundFormViewProps;
  list: SoundGenerationListViewProps;
  license: SoundLicenseNotice;
};

// 効果音の画面の表示（19_screen_sound.md の「3.」）。上に入力欄、下に生成の一覧（新しい順）、一番下にライセンスの説明
export default function SoundView(props: SoundViewProps) {
  const { license } = props;
  return (
    <div className="feature-page">
      <h1>{props.title}</h1>
      <SoundFormView {...props.form} />
      <SoundGenerationListView {...props.list} />
      <footer className="feature-page__license">
        <p>{license.credit}</p>
        <p>
          {license.licenseBefore}
          <a href={license.licenseUrl} target="_blank" rel="noopener noreferrer">
            {license.licenseLinkText}
          </a>
          {license.licenseAfter}
        </p>
      </footer>
    </div>
  );
}
