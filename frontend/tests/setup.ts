// jest-dom のマッチャー（toBeInTheDocument など）を読み込む
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// テストごとに画面・差し替えた関数・ブラウザに保存した値を元に戻す
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});
