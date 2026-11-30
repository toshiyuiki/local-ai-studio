import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import App from './App';
import { createQueryClient } from './queryClient';
// フォントはアプリに含める（社外から読み込まない。05_frontend_base.md の「2.」）
import '@fontsource-variable/noto-sans-jp';
import '@fontsource-variable/noto-sans-mono';
import './styles/variables.css';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('#root の要素が見つかりません');
}

const queryClient = createQueryClient();

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
