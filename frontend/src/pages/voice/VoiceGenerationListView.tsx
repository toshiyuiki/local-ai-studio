import {
  GenerationAudioDownload,
  GenerationAudioPlayer,
} from '../../components/generations/GenerationAudioView';
import GenerationListView, {
  type GenerationListStatus,
  type GenerationListViewProps,
} from '../../components/generations/GenerationListView';
import type { VoiceGenerationItem } from './voiceGenerationList';

/** 一覧の取得の状態（読み込めたときは null） */
export type VoiceGenerationListStatus = GenerationListStatus;

export type VoiceGenerationListViewProps = GenerationListViewProps<VoiceGenerationItem>;

// ボイスの生成の一覧の表示（1A_screen_voice.md の「3.」の「生成の一覧」）。
// 共通の表示（components/generations/GenerationListView.tsx）に、音の長さ・文章・設定の要約・音を渡す
export default function VoiceGenerationListView(props: VoiceGenerationListViewProps) {
  return (
    <GenerationListView
      {...props}
      classPrefix="voice"
      renderDateSuffix={(item) => item.audio?.duration && `（${item.audio.duration}）`}
      renderBody={(item) => (
        <>
          <p className="voice-generation__text">{item.text}</p>
          <p className="voice-generation__summary">{item.summary}</p>
          {item.audio && (
            <GenerationAudioPlayer
              audio={item.audio}
              className="voice-generation__audio"
              label={item.text}
            />
          )}
        </>
      )}
      renderExtraActions={(item) => item.audio && <GenerationAudioDownload audio={item.audio} />}
    />
  );
}
