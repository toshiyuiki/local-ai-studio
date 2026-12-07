import { useEffect, useState } from 'react';
import {
  ELAPSED_TICK_MS,
  hasRunningGenerations,
  type GenerationStatusFields,
} from '../../services/generations/generationStatus';

// 生成中の経過時間に使う今の時刻（14_screen_image.md・19_screen_sound.md の「3.」の「生成の一覧」）。
// 画像生成・効果音の Presenter で共通に使うフック（06_frontend_architecture.md の「4.」）

/**
 * 今の時刻（ミリ秒）。生成中の生成がある間だけ、1 秒ごとに数え直す
 * @param generations 生成の一覧（読み込む前は undefined）
 */
export function useElapsedNow(
  generations: readonly Pick<GenerationStatusFields, 'status'>[] | undefined,
): number {
  const [now, setNow] = useState(() => Date.now());
  const running = hasRunningGenerations(generations);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    // 生成中になったときに、すぐ今の時刻にする（止まっていた間の時刻を使わないため）
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, ELAPSED_TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [running]);
  return now;
}
