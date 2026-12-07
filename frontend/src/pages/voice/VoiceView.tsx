import VoiceFormView, { type VoiceFormViewProps } from './VoiceFormView';
import VoiceGenerationListView, {
  type VoiceGenerationListViewProps,
} from './VoiceGenerationListView';
import type { LicenseSegment } from './voiceLicense';

export type VoiceViewProps = {
  /** 見出し（「ボイス」） */
  title: string;
  form: VoiceFormViewProps;
  list: VoiceGenerationListViewProps;
  /** ライセンスの説明（url のある部分はリンクにする） */
  license: readonly LicenseSegment[];
};

// ボイスの画面の表示（1A_screen_voice.md の「3.」）。上に入力欄、下に生成の一覧（新しい順）、一番下にライセンスの説明
export default function VoiceView(props: VoiceViewProps) {
  return (
    <div className="feature-page">
      <h1>{props.title}</h1>
      <VoiceFormView {...props.form} />
      <VoiceGenerationListView {...props.list} />
      <footer className="feature-page__license">
        <p>
          {props.license.map((segment, index) =>
            segment.url ? (
              <a key={index} href={segment.url} target="_blank" rel="noopener noreferrer">
                {segment.text}
              </a>
            ) : (
              <span key={index}>{segment.text}</span>
            ),
          )}
        </p>
      </footer>
    </div>
  );
}
