import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMatch, useParams } from 'react-router';
import { useAuthenticatedUser } from '../../contexts/AuthContext';
import { isLoadingQuery } from '../../services/errors/loadErrors';
import {
  enabledFeatures,
  IMAGE_LIBRARIES_LABEL,
  hasImageLibraries,
  imageLibrariesPath,
  projectPath,
} from '../../services/projects/features';
import { parseRouteId } from '../../services/routing/routeParams';
import { saveLastProjectId } from '../../services/projects/lastProject';
import { fetchProject } from '../../services/projects/projectsApi';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import type { FeatureKey, ProjectResponse } from '../../services/projects/types';
import type { ConversationKind } from '../../services/conversation/types';
import { isProjectNotFound, toProjectLoadErrorMessage } from './projectLayoutMessages';
import type { ProjectLayoutStatus, ProjectLayoutViewProps } from './ProjectLayoutView';

/** 左のメニューの項目（自分の View の Props から取る。06 の「4.」の依存の向き） */
type SidebarItem = ProjectLayoutViewProps['sidebarItems'][number];

type ProjectLayoutPresenter = {
  viewProps: Omit<ProjectLayoutViewProps, 'children' | 'conversationList'>;
  /** 読み込めたプロジェクト（読み込めていなければ null） */
  project: ProjectResponse | null;
  /**
   * 右のカラムに出す会話の一覧の種類（チャットの画面でチャットが有効なときは chat、RAG の画面で RAG が有効なときは rag、
   * ほかは null で右のカラムを出さない。17_screen_layout.md の「4.」）。
   * 表示のためだけで、会話の API の権限はサーバーが確かめる
   */
  conversationListKind: ConversationKind | null;
};

/** 機能の左のメニューの項目のアイコン（03_ui_policy.md の「4.」の「アイコン」） */
const FEATURE_ICONS: Record<FeatureKey, NonNullable<SidebarItem['icon']>> = {
  chat: 'chat',
  image: 'brush',
  rag: 'menu_book',
  image_search: 'image_search',
  model3d: 'view_in_ar',
  sound: 'graphic_eq',
  voice: 'record_voice_over',
};

/** 左のメニューの「管理画面」（管理者だけ。区切りの線のあとに出す） */
const ADMIN_ITEM: SidebarItem = {
  to: '/admin',
  label: '管理画面',
  separatorBefore: true,
  icon: 'admin_panel_settings',
};

/**
 * 左のメニューの項目（17_screen_layout.md の「3.」）。
 * 有効な機能（並びは FEATURES の順）、画像検索が有効なときの「画像ライブラリ」（「画像検索」のすぐ後ろ。
 * 3D モデルはその後ろ。18_screen_model3d.md の「2.」。効果音は 3D モデルの後ろ。19_screen_sound.md の「2.」。
 * ボイスは効果音の後ろ。1A_screen_voice.md の「2.」）、管理者だけの「管理画面」。
 * プロジェクトを読み込めていない（取得中・エラー）ときは、機能の項目を出さない（「管理画面」は出す）
 */
function sidebarItems(project: ProjectResponse | null, isAdmin: boolean): SidebarItem[] {
  const items: SidebarItem[] = [];
  if (project) {
    for (const feature of enabledFeatures(project.features)) {
      items.push({
        to: projectPath(project.id, feature.key),
        label: feature.label,
        icon: FEATURE_ICONS[feature.key],
      });
      if (feature.key === 'image_search' && hasImageLibraries(project.features)) {
        items.push({
          to: imageLibrariesPath(project.id),
          label: IMAGE_LIBRARIES_LABEL,
          icon: 'photo_library',
        });
      }
    }
  }
  if (isAdmin) items.push(ADMIN_ITEM);
  return items;
}

// /projects/:projectId の土台の Presenter（11_screen_user_project.md の「2.」、17_screen_layout.md）。
// GET /api/projects/{project_id} でプロジェクトの情報（有効な機能）を取得する。
// 画面での確認は表示のためだけで、メンバーかどうか・管理者かどうかはサーバーが確かめる
export function useProjectLayoutPresenter(): ProjectLayoutPresenter {
  const params = useParams();
  const { user } = useAuthenticatedUser();
  // チャット・RAG の画面（/projects/:projectId/chat・rag 以下）を開いているときだけ一致する
  const chatMatch = useMatch('/projects/:projectId/chat/*');
  const ragMatch = useMatch('/projects/:projectId/rag/*');
  const projectId = parseRouteId(params.projectId);
  const query = useQuery({
    queryKey: projectQueryKeys.detail(projectId ?? 0),
    queryFn: () => fetchProject(projectId ?? 0),
    // ID の形が正しくないときは呼ばない（存在しないプロジェクトとして扱う）
    enabled: projectId !== null,
  });
  const project = query.data ?? null;

  // 最後に使ったプロジェクトとして保存する（`/` を開いたときに移る先）
  const loadedId = project?.id;
  useEffect(() => {
    if (loadedId !== undefined) saveLastProjectId(loadedId);
  }, [loadedId]);

  function status(): ProjectLayoutStatus | null {
    if (projectId === null) return { kind: 'notFound' };
    if (isLoadingQuery(query)) return { kind: 'loading' };
    if (query.isError) {
      return isProjectNotFound(query.error)
        ? { kind: 'notFound' }
        : { kind: 'error', message: toProjectLoadErrorMessage(query.error) };
    }
    return null;
  }

  function conversationListKind(): ConversationKind | null {
    if (!project) return null;
    if (chatMatch !== null && project.features.chat) return 'chat';
    if (ragMatch !== null && project.features.rag) return 'rag';
    return null;
  }

  return {
    viewProps: {
      sidebarItems: sidebarItems(project, user.role === 'admin'),
      status: status(),
      onReload: () => void query.refetch(),
    },
    project,
    conversationListKind: conversationListKind(),
  };
}
