import {
  GenerationAudioDownload,
  GenerationAudioPlayer,
} from '../../components/generations/GenerationAudioView';
import GenerationListView, {
  type GenerationListStatus,
  type GenerationListViewProps,
} from '../../components/generations/GenerationListView';
import type { SoundGenerationItem } from './soundGenerationList';

/** 一覧の取得の状態（読み込めたときは null） */
export type SoundGenerationListStatus = GenerationListStatus;

export type SoundGenerationListViewProps = GenerationListViewProps<SoundGenerationItem>;

// 効果音の生成の一覧の表示（19_screen_sound.md の「3.」の「生成の一覧」）。
// 共通の表示（components/generations/GenerationListView.tsx）に、説明・設定の要約・音を渡す
export default function SoundGenerationListView(props: SoundGenerationListViewProps) {
  return (
    <GenerationListView
      {...props}
      classPrefix="sound"
      renderBody={(item) => (
        <>
          <p className="sound-generation__prompt">{item.prompt}</p>
          <p className="sound-generation__summary">{item.summary}</p>
          {item.audio && (
            <GenerationAudioPlayer
              audio={item.audio}
              className="sound-generation__audio"
              label={item.prompt}
            />
          )}
        </>
      )}
      renderExtraActions={(item) => item.audio && <GenerationAudioDownload audio={item.audio} />}
    />
  );
}
