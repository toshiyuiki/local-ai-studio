import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { activeLabel, roleLabel } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import {
  fetchAdminProject,
  fetchMembers,
  removeMember,
  updateProject,
} from '../../../services/admin/projectsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type {
  AdminProject,
  AdminProjectUpdateRequest,
  ProjectMember,
} from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateProjectName,
  type FieldErrors,
} from '../../../services/admin/validation';
import { parseRouteId } from '../../../services/routing/routeParams';
import {
  archiveErrorMessage,
  archiveSuccessMessage,
  errorMessage,
  successMessage,
  type FormMessage,
} from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import type { ProjectFormField } from './ProjectCreateDialogView';
import type { ProjectDetailViewProps } from './ProjectDetailView';
import {
  ARCHIVE_CONFIRM_MESSAGE,
  changedProjectFields,
  removeMemberConfirmMessage,
  toFeatureCheckboxes,
  toProjectDraft,
  type ProjectDraft,
} from './projectForm';
import type { ProjectImageLibrariesSectionProps } from './projectImageLibraries';
import type { ProjectKnowledgeBasesSectionProps } from './projectKnowledgeBases';
import type { ProjectLlmModelsSectionProps } from './projectLlmModels';
import { useRefreshAfterProjectChange } from './useRefreshAfterProjectChange';

/** 出している確認のダイアログ */
type ConfirmState = { kind: 'archive' } | { kind: 'removeMember'; member: ProjectMember } | null;

/** メンバーの追加のダイアログに渡す値 */
export type MemberDialogProps = {
  projectId: number;
  memberUserIds: readonly number[];
  onClose: () => void;
  onAdded: (member: ProjectMember) => void;
};

type ProjectDetailPresenter = {
  viewProps: ProjectDetailViewProps;
  /** 「利用できる LLM」の区画に渡す値（プロジェクトを読み込めていないときは null） */
  llmModels: ProjectLlmModelsSectionProps | null;
  /** 「利用できるナレッジ」の区画に渡す値（プロジェクトを読み込めていないときは null） */
  knowledgeBases: ProjectKnowledgeBasesSectionProps | null;
  /** 「利用できる画像生成モデル」「利用できる LoRA」の区画に渡す値（プロジェクトを読み込めていないときは null） */
  imageAllowances: { projectId: number; imageEnabled: boolean } | null;
  /** 「利用できる画像ライブラリ」の区画に渡す値（プロジェクトを読み込めていないときは null） */
  imageLibraries: ProjectImageLibrariesSectionProps | null;
  /** メンバーの追加のダイアログ（閉じているときは null） */
  memberDialog: MemberDialogProps | null;
};

// プロジェクトの詳細・変更・メンバーの Presenter（11_screen_user_project.md の「6.」）
export function useProjectDetailPresenter(): ProjectDetailPresenter {
  const params = useParams();
  const projectId = parseRouteId(params.projectId);
  const id = projectId ?? 0;
  const queryClient = useQueryClient();
  const refreshAfterProjectChange = useRefreshAfterProjectChange();

  const projectQuery = useQuery({
    queryKey: adminQueryKeys.project(id),
    queryFn: () => fetchAdminProject(id),
    enabled: projectId !== null,
  });
  const membersQuery = useQuery({
    queryKey: adminQueryKeys.members(id),
    queryFn: () => fetchMembers(id),
    enabled: projectId !== null && projectQuery.isSuccess,
  });
  const project = projectQuery.data ?? null;

  // 基本の情報の入力（null のときは、サーバーの値をそのまま表示する）
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ProjectFormField>>({});
  const [basicMessage, setBasicMessage] = useState<FormMessage | null>(null);
  const [archiveMessage, setArchiveMessage] = useState<FormMessage | null>(null);
  const [membersMessage, setMembersMessage] = useState<FormMessage | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);

  /** プロジェクトを変えたあと：詳細に結果を反映し、一覧などを取り直し、ヘッダーの一覧を最新にする */
  async function afterProjectUpdate(updated: AdminProject) {
    queryClient.setQueryData(adminQueryKeys.project(updated.id), updated);
    await refreshAfterProjectChange();
  }

  const basicMutation = useMutation({
    mutationFn: (body: AdminProjectUpdateRequest) => updateProject(id, body),
    onSuccess: async (updated) => {
      setDraft(null);
      setBasicMessage(successMessage('保存しました'));
      await afterProjectUpdate(updated);
    },
    onError: (error) => setBasicMessage(errorMessage(toMutationErrorMessage(error, '保存'))),
  });

  const archiveMutation = useMutation({
    mutationFn: (archived: boolean) => updateProject(id, { is_archived: archived }),
    onSuccess: async (updated) => {
      setArchiveMessage(archiveSuccessMessage(updated.is_archived));
      await afterProjectUpdate(updated);
    },
    onError: (error, archived) => setArchiveMessage(archiveErrorMessage(error, archived)),
    onSettled: () => setConfirm(null),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: number) => removeMember(id, userId),
    onSuccess: async () => {
      setMembersMessage(successMessage('メンバーから外しました'));
      await refreshAfterProjectChange();
    },
    onError: (error) =>
      setMembersMessage(errorMessage(toMutationErrorMessage(error, 'メンバーから外すことが'))),
    onSettled: () => setConfirm(null),
  });

  const values = draft ?? (project ? toProjectDraft(project) : null);
  const changes = project && values ? changedProjectFields(project, values) : {};
  const hasChanges = Object.keys(changes).length > 0;
  const members = membersQuery.data ?? [];

  function updateDraft(patch: Partial<ProjectDraft>) {
    if (!values) return;
    setDraft({ ...values, ...patch });
    setBasicMessage(null);
  }

  function save() {
    if (!values || basicMutation.isPending || !hasChanges) return;
    const errors = collectErrors<ProjectFormField>({
      name: validateProjectName(values.name),
      description: validateDescription(values.description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    basicMutation.mutate(changes);
  }

  function confirmProps(): ProjectDetailViewProps['confirm'] {
    if (confirm === null) return null;
    const cancel = () => setConfirm(null);
    if (confirm.kind === 'archive') {
      return {
        title: 'プロジェクトをアーカイブする',
        message: ARCHIVE_CONFIRM_MESSAGE,
        confirmLabel: 'アーカイブする',
        danger: true,
        busy: archiveMutation.isPending,
        onConfirm: () => archiveMutation.mutate(true),
        onCancel: cancel,
      };
    }
    const { member } = confirm;
    return {
      title: 'メンバーから外す',
      message: removeMemberConfirmMessage(member.display_name),
      confirmLabel: '外す',
      danger: true,
      busy: removeMutation.isPending,
      onConfirm: () => removeMutation.mutate(member.user_id),
      onCancel: cancel,
    };
  }

  return {
    viewProps: {
      status:
        projectId === null
          ? { kind: 'notFound' }
          : toLoadStatus(projectQuery, 'プロジェクトの情報'),
      onReload: () => void projectQuery.refetch(),
      basic: values
        ? {
            name: values.name,
            description: values.description,
            features: toFeatureCheckboxes(values.features),
            fieldErrors,
            canSave: hasChanges && !basicMutation.isPending,
            saving: basicMutation.isPending,
            message: basicMessage,
            onNameChange: (value) => {
              updateDraft({ name: value });
              setFieldErrors((current) => ({ ...current, name: undefined }));
            },
            onDescriptionChange: (value) => {
              updateDraft({ description: value });
              setFieldErrors((current) => ({ ...current, description: undefined }));
            },
            onFeatureChange: (key, value) =>
              values && updateDraft({ features: { ...values.features, [key]: value } }),
            onSave: save,
          }
        : null,
      archive: project
        ? {
            archived: project.is_archived,
            busy: archiveMutation.isPending,
            message: archiveMessage,
            onArchive: () => {
              setArchiveMessage(null);
              setConfirm({ kind: 'archive' });
            },
            onUnarchive: () => {
              setArchiveMessage(null);
              archiveMutation.mutate(false);
            },
          }
        : null,
      members: project
        ? {
            status: toLoadStatus(membersQuery, 'メンバーの一覧'),
            rows: members.map((member) => ({
              userId: member.user_id,
              displayName: member.display_name,
              loginId: member.login_id,
              role: roleLabel(member.role),
              status: activeLabel(member.is_active),
              joinedAt: formatDateTime(member.joined_at),
            })),
            message: membersMessage,
            onReload: () => void membersQuery.refetch(),
            onAdd: () => {
              setMembersMessage(null);
              setMemberDialogOpen(true);
            },
            onRemove: (userId) => {
              const member = members.find((m) => m.user_id === userId);
              if (!member) return;
              setMembersMessage(null);
              setConfirm({ kind: 'removeMember', member });
            },
          }
        : null,
      confirm: confirmProps(),
    },
    llmModels: project
      ? {
          projectId: project.id,
          chatEnabled: project.features.chat,
          ragEnabled: project.features.rag,
        }
      : null,
    knowledgeBases: project ? { projectId: project.id, ragEnabled: project.features.rag } : null,
    imageAllowances: project
      ? { projectId: project.id, imageEnabled: project.features.image }
      : null,
    imageLibraries: project
      ? { projectId: project.id, imageSearchEnabled: project.features.image_search }
      : null,
    memberDialog:
      memberDialogOpen && projectId !== null
        ? {
            projectId,
            memberUserIds: members.map((member) => member.user_id),
            onClose: () => setMemberDialogOpen(false),
            onAdded: (member) => {
              setMemberDialogOpen(false);
              setMembersMessage(successMessage(`${member.display_name}さんを追加しました`));
            },
          }
        : null,
  };
}
