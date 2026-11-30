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
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
