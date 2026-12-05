import ProjectFeatureView from '../../components/ProjectFeatureView';
import SoundView from './SoundView';
import { useSoundPresenter } from './useSoundPresenter';

// 効果音の画面（/projects/:projectId/sound。19_screen_sound.md の「3.」）。
// 効果音が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function SoundPage() {
  const { disabledViewProps, viewProps } = useSoundPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <SoundView {...viewProps} />;
}
