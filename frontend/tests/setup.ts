// jest-dom のマッチャー（toBeInTheDocument など）を読み込む
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// findBy・waitFor の待ち時間（既定は 1 秒）。画面は開いたときに読み込むため（05_frontend_base.md の「4.」の「画面ごとの読み込み」）、
// テストをまとめて並列で動かすと、画面のファイルを初めて読み込むのに 1 秒を超えることがある
configure({ asyncUtilTimeout: 5000 });

// テストごとに画面・差し替えた関数・ブラウザに保存した値を元に戻す
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});
