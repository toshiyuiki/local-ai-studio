import type {
  AdminKnowledgeBase,
  AdminLlmModel,
  AdminProject,
  AdminUser,
  AdminUserDetail,
  ImageLibrary,
  KnowledgeDocument,
  LibraryImage,
  ProjectImageLibrary,
  ProjectKnowledgeBase,
  ProjectLlmModel,
  ProjectMember,
} from '../../src/services/admin/types';

// 管理画面のテストで使うデータ（20_api_auth_user_project.md の JSON の例の形）

const CREATED_AT = '2026-11-13T10:00:00+09:00';

/** ユーザー（一般） */
export const ADMIN_USER: AdminUser = {
  id: 2,
  login_id: 'yamada',
  display_name: '山田',
  role: 'user',
  is_active: true,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** ログイン中の管理者自身（mockApi の ADMIN_ME と同じ ID） */
export const SELF_ADMIN_USER: AdminUser = {
  id: 1,
  login_id: 'admin',
  display_name: '管理者さん',
  role: 'admin',
  is_active: true,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** ユーザーの詳細（参加しているプロジェクトつき） */
export const ADMIN_USER_DETAIL: AdminUserDetail = {
  ...ADMIN_USER,
  projects: [
    { id: 1, name: 'サンプルプロジェクト', is_archived: false, joined_at: CREATED_AT },
    { id: 3, name: '古いプロジェクト', is_archived: true, joined_at: CREATED_AT },
  ],
};

/** プロジェクト */
export const ADMIN_PROJECT: AdminProject = {
  id: 1,
  name: 'サンプルプロジェクト',
  description: '説明',
  features: {
    chat: true,
    image: false,
    rag: false,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
  is_archived: false,
  member_count: 1,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** アーカイブしたプロジェクト */
export const ARCHIVED_PROJECT: AdminProject = {
  ...ADMIN_PROJECT,
  id: 3,
  name: '古いプロジェクト',
  features: {
    chat: false,
    image: false,
    rag: false,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
  is_archived: true,
  member_count: 0,
};

/** メンバー */
export const MEMBER: ProjectMember = {
  user_id: 2,
  login_id: 'yamada',
  display_name: '山田',
  role: 'user',
  is_active: true,
  joined_at: CREATED_AT,
};

/** Ollama にある LLM */
export const LLM_QWEN: AdminLlmModel = {
  name: 'qwen2.5:0.5b',
  parameter_size: '494.03M',
  size: 397821319,
  modified_at: CREATED_AT,
  project_count: 2,
};

/** Ollama にある LLM（パラメータ数なし、どのプロジェクトも許可していない） */
export const LLM_GEMMA: AdminLlmModel = {
  name: 'gemma3:270m',
  parameter_size: null,
  size: 291554930,
  modified_at: CREATED_AT,
  project_count: 0,
};

/** プロジェクトで許可している LLM */
export function projectLlmModel(name: string): ProjectLlmModel {
  return { name, created_at: CREATED_AT };
}

/** プロジェクトで許可している画像生成モデル・LoRA（どちらも同じ形） */
export function projectImageAllowance(name: string): { name: string; created_at: string } {
  return { name, created_at: CREATED_AT };
}

/** ナレッジ（22_api_rag.md の「3.」の JSON の例の形） */
export const KNOWLEDGE_BASE: AdminKnowledgeBase = {
  id: 1,
  name: '社内規程',
  description: '就業規則・経費精算のルール',
  is_archived: false,
  document_count: 3,
  project_count: 2,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** アーカイブしたナレッジ */
export const ARCHIVED_KNOWLEDGE_BASE: AdminKnowledgeBase = {
  ...KNOWLEDGE_BASE,
  id: 2,
  name: '古い規程',
  description: '',
  is_archived: true,
  document_count: 0,
  project_count: 1,
};

/** 文書（完了） */
export const DOCUMENT_READY: KnowledgeDocument = {
  id: 5,
  name: '就業規則.md',
  char_count: 12034,
  chunk_count: 38,
  status: 'ready',
  error_message: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** 文書（状態などを変えて作る） */
export function knowledgeDocument(patch: Partial<KnowledgeDocument>): KnowledgeDocument {
  return { ...DOCUMENT_READY, ...patch };
}

/** プロジェクトに割り当てたナレッジ */
export function projectKnowledgeBase(kb: AdminKnowledgeBase): ProjectKnowledgeBase {
  return { id: kb.id, name: kb.name, is_archived: kb.is_archived, created_at: CREATED_AT };
}

/** 画像ライブラリ（25_api_image_search.md の「3.」の JSON の例の形） */
export const IMAGE_LIBRARY: ImageLibrary = {
  id: 1,
  name: 'キャラクター資料',
  description: '公開済みのキャラクターのイラスト',
  is_archived: false,
  image_count: 24,
  project_count: 1,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** アーカイブした画像ライブラリ */
export const ARCHIVED_IMAGE_LIBRARY: ImageLibrary = {
  ...IMAGE_LIBRARY,
  id: 2,
  name: '古い資料',
  description: '',
  is_archived: true,
  image_count: 0,
  project_count: 1,
};

/** ライブラリの画像（完了。25 の「3.」の JSON の例の形） */
export const LIBRARY_IMAGE_READY: LibraryImage = {
  id: 7,
  name: 'chara_01.png',
  content_type: 'image/png',
  byte_size: 524288,
  width: 1200,
  height: 1600,
  status: 'ready',
  error_message: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
};

/** ライブラリの画像（状態などを変えて作る） */
export function libraryImage(patch: Partial<LibraryImage>): LibraryImage {
  return { ...LIBRARY_IMAGE_READY, ...patch };
}

/** プロジェクトに割り当てた画像ライブラリ */
export function projectImageLibrary(library: ImageLibrary): ProjectImageLibrary {
  return {
    id: library.id,
    name: library.name,
    is_archived: library.is_archived,
    created_at: CREATED_AT,
  };
}
