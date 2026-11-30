import { defineConfig } from '@hey-api/openapi-ts';

// backend の OpenAPI から、API の型だけを作る（06_frontend_architecture.md の「8.」）
// API を呼ぶ関数は作らせない（api/client.ts と services/ の関数を使う）
// frontend のコンテナの中で `npm run generate:api` で実行する（backend のコンテナが動いている必要がある）
export default defineConfig({
  input: 'http://backend:8000/api/openapi.json',
  output: {
    path: 'src/api/generated',
    // 型のファイル（types.gen.ts）だけを作り、まとめて書き出すファイル（index.ts）は作らない
    entryFile: false,
    // プロジェクトの Prettier の設定で整形する（format:check を通すため）
    postProcess: ['prettier'],
  },
  plugins: ['@hey-api/typescript'],
});
