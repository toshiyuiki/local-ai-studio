import ProjectFeatureView from '../../components/ProjectFeatureView';
import VoiceView from './VoiceView';
import { useVoicePresenter } from './useVoicePresenter';

// ボイスの画面（/projects/:projectId/voice。1A_screen_voice.md の「3.」）。
// ボイスが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function VoicePage() {
  const { disabledViewProps, viewProps } = useVoicePresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <VoiceView {...viewProps} />;
}
