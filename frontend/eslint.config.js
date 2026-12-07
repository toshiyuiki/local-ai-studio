import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

// View（表示だけの部品）は、Model・ログイン状態・API を直接使わない
const VIEW_IMPORT_PATTERN = {
  group: ['**/services/**', '**/contexts/**', '**/api/**'],
  allowTypeImports: true,
  message:
    'View は services/・contexts/・api/ を import しません。値と関数は Presenter から props で受け取ってください',
};

// 画面の土台（layouts/）は、画面（pages/）を import しない。土台に差し込む部品は components/ に置く
const LAYOUT_IMPORT_PATTERN = {
  group: ['**/pages/**'],
  allowTypeImports: true,
  message:
    'layouts/ は pages/ を import しません。土台に差し込む部品は components/ に置いてください',
};

const VIEW_FILES = [
  'src/**/*View.tsx',
  'src/components/ui/**/*.{ts,tsx}',
  'src/components/Header.tsx',
  'src/components/Sidebar.tsx',
  // 画面を開いたときに読み込む部品も表示だけ（05_frontend_base.md の「4.」の「画面ごとの読み込み」）
  'src/components/LazyPage.tsx',
  // 3D 表示の部品も表示だけの部品（View と同じ扱い。18_screen_model3d.md の「7.」）。three.js の部分（model3dScene.ts）も含めて当てはまる
  'src/components/model3d-viewer/**/*.{ts,tsx}',
];

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  // 依存の向きの確認（06_frontend_architecture.md の「6.」）。型だけの import（import type）は使ってよい
  // （同じルールを複数の設定で指定すると後のものだけが効くため、layouts/ の View は両方をまとめて指定する）
  {
    files: VIEW_FILES,
    rules: {
      'no-restricted-imports': ['error', { patterns: [VIEW_IMPORT_PATTERN] }],
    },
  },
  {
    files: ['src/layouts/**/*.{ts,tsx}'],
    ignores: VIEW_FILES,
    rules: {
      'no-restricted-imports': ['error', { patterns: [LAYOUT_IMPORT_PATTERN] }],
    },
  },
  {
    files: ['src/layouts/**/*View.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [VIEW_IMPORT_PATTERN, LAYOUT_IMPORT_PATTERN] },
      ],
    },
  },
  {
    // Model（services/）は、React とログイン状態に依存しない
    files: ['src/services/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['react', 'react-dom', 'react-router'].map((name) => ({
            name,
            allowTypeImports: true,
            message: 'services/ は React・React Router に依存しません',
          })),
          patterns: [
            {
              group: ['react/*', 'react-dom/*', '**/contexts/**'],
              allowTypeImports: true,
              message: 'services/ は React・contexts/ に依存しません',
            },
          ],
        },
      ],
    },
  },
  // Prettier と競合するルールを無効にする（最後に置く）
  prettier,
);
