import { Route, Routes } from 'react-router';
import { lazyPage } from './components/LazyPage';
import LoadingText from './components/ui/LoadingText';
import ReloadableError from './components/ui/ReloadableError';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import RequireAuth from './contexts/RequireAuth';
import { ThemeProvider } from './contexts/ThemeContext';
import AdminLayout from './layouts/AdminLayout/AdminLayout';
import AppLayout from './layouts/AppLayout';
import NoSidebarLayout from './layouts/NoSidebarLayout';
import ProjectLayout from './layouts/ProjectLayout/ProjectLayout';
import LoginPage from './pages/login/LoginPage';

// ログイン画面以外の画面は、開いたときに読み込む（05_frontend_base.md の「4.」の「画面ごとの読み込み」）
const AuditLogListPage = lazyPage(() => import('./pages/admin/audit-logs/AuditLogListPage'));
const ImageLibraryDetailPage = lazyPage(
  () => import('./pages/admin/image-libraries/ImageLibraryDetailPage'),
);
const ImageLibraryListPage = lazyPage(
  () => import('./pages/admin/image-libraries/ImageLibraryListPage'),
);
const ImageModelListPage = lazyPage(() => import('./pages/admin/image-models/ImageModelListPage'));
const KnowledgeBaseDetailPage = lazyPage(
  () => import('./pages/admin/knowledge-bases/KnowledgeBaseDetailPage'),
);
const KnowledgeBaseListPage = lazyPage(
  () => import('./pages/admin/knowledge-bases/KnowledgeBaseListPage'),
);
const LlmModelListPage = lazyPage(() => import('./pages/admin/llm-models/LlmModelListPage'));
const ProjectDetailPage = lazyPage(() => import('./pages/admin/projects/ProjectDetailPage'));
const ProjectListPage = lazyPage(() => import('./pages/admin/projects/ProjectListPage'));
const SystemStatusPage = lazyPage(() => import('./pages/admin/system-status/SystemStatusPage'));
const UserDetailPage = lazyPage(() => import('./pages/admin/users/UserDetailPage'));
const UserListPage = lazyPage(() => import('./pages/admin/users/UserListPage'));
const ChatPage = lazyPage(() => import('./pages/chat/ChatPage'));
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'));
const PasswordChangePage = lazyPage(() => import('./pages/password-change/PasswordChangePage'));
const ImageLibrariesPage = lazyPage(() => import('./pages/image-libraries/ImageLibrariesPage'));
const ImageSearchPage = lazyPage(() => import('./pages/image-search/ImageSearchPage'));
const ImagesPage = lazyPage(() => import('./pages/images/ImagesPage'));
const Model3dPage = lazyPage(() => import('./pages/model3d/Model3dPage'));
const ProjectIndexPage = lazyPage(() => import('./pages/project-feature/ProjectIndexPage'));
const ProjectSelectPage = lazyPage(() => import('./pages/project-select/ProjectSelectPage'));
const RagPage = lazyPage(() => import('./pages/rag/RagPage'));
const SoundPage = lazyPage(() => import('./pages/sound/SoundPage'));
const VoicePage = lazyPage(() => import('./pages/voice/VoicePage'));
const AccountUsagePage = lazyPage(() => import('./pages/usage/AccountUsagePage'));
const AdminUsagePage = lazyPage(() => import('./pages/usage/AdminUsagePage'));

// ルーティングの定義（11_screen_user_project.md の「1.」）
function AppRoutes() {
  const { state, reload } = useAuth();

  // ログイン状態の確認が終わるまでは、ログイン画面と通常の画面のどちらも出さない
  if (state.status === 'loading') {
    return <LoadingText className="app-status" />;
  }
  if (state.status === 'error') {
    return (
      <ReloadableError
        className="app-status"
        message="サーバーに接続できませんでした"
        onReload={reload}
      />
    );
  }

  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        {/* サイドバーのない画面 */}
        <Route element={<NoSidebarLayout />}>
          <Route index element={<ProjectSelectPage />} />
          <Route path="account/password" element={<PasswordChangePage />} />
          <Route path="account/usage" element={<AccountUsagePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        {/* プロジェクトの画面（機能のメニュー） */}
        <Route path="projects/:projectId" element={<ProjectLayout />}>
          <Route index element={<ProjectIndexPage />} />
          {/* 新しい会話（chat）と会話（chat/:conversationId）を1つのルートにし、
              アドレスを置き換えても画面（Presenter の状態）を作り直さない（12_screen_chat.md の「4.」） */}
          <Route path="chat/:conversationId?" element={<ChatPage />} />
          <Route path="images" element={<ImagesPage />} />
          {/* RAG チャットもチャットと同じく1つのルートにする（13_screen_rag.md の「1.」） */}
          <Route path="rag/:conversationId?" element={<RagPage />} />
          <Route path="image-search" element={<ImageSearchPage />} />
          {/* 画像ライブラリの閲覧（16_screen_image_search.md の「8.」。アドレスは features.ts の IMAGE_LIBRARIES_PATH と同じ） */}
          <Route path="image-libraries" element={<ImageLibrariesPage />} />
          {/* 3D モデルも一覧と詳細（model3d/:itemId）を1つのルートにし、詳細を開いても入力を残す（18_screen_model3d.md の「1.」） */}
          <Route path="model3d/:itemId?" element={<Model3dPage />} />
          {/* 効果音（19_screen_sound.md の「1.」。生成ごとのアドレスは付けない） */}
          <Route path="sound" element={<SoundPage />} />
          {/* ボイス（1A_screen_voice.md の「1.」。生成ごとのアドレスは付けない） */}
          <Route path="voice" element={<VoicePage />} />
        </Route>
        {/* 管理画面（管理のメニュー） */}
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<SystemStatusPage />} />
          <Route path="users" element={<UserListPage />} />
          <Route path="users/:userId" element={<UserDetailPage />} />
          <Route path="projects" element={<ProjectListPage />} />
          <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="llm-models" element={<LlmModelListPage />} />
          <Route path="image-models" element={<ImageModelListPage />} />
          <Route path="knowledge-bases" element={<KnowledgeBaseListPage />} />
          <Route path="knowledge-bases/:knowledgeBaseId" element={<KnowledgeBaseDetailPage />} />
          <Route path="image-libraries" element={<ImageLibraryListPage />} />
          <Route path="image-libraries/:libraryId" element={<ImageLibraryDetailPage />} />
          <Route path="usage" element={<AdminUsagePage />} />
          <Route path="audit-logs" element={<AuditLogListPage />} />
        </Route>
      </Route>
    </Routes>
  );
}

// テーマ（ThemeProvider）はログインの画面でも使うので、いちばん外に置く。
// BrowserRouter・QueryClientProvider は main.tsx で包む。テストでは MemoryRouter と、テストごとの QueryClient で包む
export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ThemeProvider>
  );
}
