/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Windows のフォルダをマウントすると変更の通知が届かないため、ポーリングで変更を検知する
    watch: {
      usePolling: true,
    },
    // ほかのサイト（別のポートの localhost を含む）からの CORS を許可しない（CSRF 対策。20_api_auth_user_project.md）
    cors: false,
    // /api から始まるリクエストを backend へ転送する（CORS の設定を不要にする）
    proxy: {
      '/api': {
        target: 'http://backend:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    // 警告の上限（既定は 500kB）。three.js（3D 表示の本体。約 640kB）は 3D モデルの画面を開いたときだけ読み込むが、
    // three.js そのものの大きさで、これ以上は小さくできないため上げる（05_frontend_base.md の「4.」の「画面ごとの読み込み」）
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'jsdom',
    // 1 件ごとの上限（既定は 5 秒）。findBy・waitFor の待ち時間（tests/setup.ts で 5 秒）より長くし、
    // 失敗したときに Testing Library の DOM の中身を付けたエラーが出るようにする
    testTimeout: 15000,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
