import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { fetchKnowledgeBase, updateKnowledgeBase } from '../../../services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminKnowledgeBase, KnowledgeBaseUpdateRequest } from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateKnowledgeBaseName,
  type FieldErrors,
} from '../../../services/admin/validation';
import { projectQueryKeys } from '../../../services/projects/queryKeys';
import { parseRouteId } from '../../../services/routing/routeParams';
import {
  archiveErrorMessage,
  archiveSuccessMessage,
  errorMessage,
  successMessage,
  type FormMessage,
} from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import type { KnowledgeBaseDetailViewProps } from './KnowledgeBaseDetailView';
import {
  changedKnowledgeBaseFields,
  KNOWLEDGE_BASE_ARCHIVE_CONFIRM_MESSAGE,
  toKnowledgeBaseDraft,
  type KnowledgeBaseDraft,
  type KnowledgeBaseFormField,
} from './knowledgeBaseForm';
import type { KnowledgeDocumentsSectionProps } from './knowledgeDocuments';

type KnowledgeBaseDetailPresenter = {
  viewProps: KnowledgeBaseDetailViewProps;
  /** 「文書」の区画に渡す値（ナレッジを読み込めていないときは null） */
  documents: KnowledgeDocumentsSectionProps | null;
};

// ナレッジの詳細・変更・アーカイブの Presenter（13_screen_rag.md の「2.」）
export function useKnowledgeBaseDetailPresenter(): KnowledgeBaseDetailPresenter {
  const params = useParams();
  const knowledgeBaseId = parseRouteId(params.knowledgeBaseId);
  const id = knowledgeBaseId ?? 0;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: adminQueryKeys.knowledgeBase(id),
    queryFn: () => fetchKnowledgeBase(id),
    enabled: knowledgeBaseId !== null,
  });
  const knowledgeBase = query.data ?? null;

  // 基本の情報の入力（null のときは、サーバーの値をそのまま表示する）
  const [draft, setDraft] = useState<KnowledgeBaseDraft | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<KnowledgeBaseFormField>>({});
  const [basicMessage, setBasicMessage] = useState<FormMessage | null>(null);
  const [archiveMessage, setArchiveMessage] = useState<FormMessage | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  /** ナレッジを変えたあと：詳細に結果を反映し、関係する一覧を最新にする */
  async function afterUpdate(updated: AdminKnowledgeBase) {
    queryClient.setQueryData(adminQueryKeys.knowledgeBase(updated.id), updated);
    // プロジェクトの画面（GET /api/projects/{id}）の knowledge_bases（名前・アーカイブ）を古いまま使わないよう、キャッシュを消す
    queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    // プロジェクトの詳細の「利用できるナレッジ」（名前・アーカイブ済みか）を、次に開いたときに取り直す
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.projects });
    // ナレッジの一覧（名前・状態）を取り直す（文書の一覧は変わらないので、一覧だけ）
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.knowledgeBases, exact: true });
  }

  const basicMutation = useMutation({
    mutationFn: (body: KnowledgeBaseUpdateRequest) => updateKnowledgeBase(id, body),
    onSuccess: async (updated) => {
      setDraft(null);
      setBasicMessage(successMessage('保存しました'));
      await afterUpdate(updated);
    },
    onError: (error) => setBasicMessage(errorMessage(toMutationErrorMessage(error, '保存'))),
  });

  const archiveMutation = useMutation({
    mutationFn: (archived: boolean) => updateKnowledgeBase(id, { is_archived: archived }),
    onSuccess: async (updated) => {
      setArchiveMessage(archiveSuccessMessage(updated.is_archived));
      await afterUpdate(updated);
    },
    onError: (error, archived) => setArchiveMessage(archiveErrorMessage(error, archived)),
    onSettled: () => setConfirmArchive(false),
  });

  const values = draft ?? (knowledgeBase ? toKnowledgeBaseDraft(knowledgeBase) : null);
  const changes = knowledgeBase && values ? changedKnowledgeBaseFields(knowledgeBase, values) : {};
  const hasChanges = Object.keys(changes).length > 0;

  function updateDraft(patch: Partial<KnowledgeBaseDraft>) {
    if (!values) return;
    setDraft({ ...values, ...patch });
    setBasicMessage(null);
  }

  function save() {
    if (!values || basicMutation.isPending || !hasChanges) return;
    const errors = collectErrors<KnowledgeBaseFormField>({
      name: validateKnowledgeBaseName(values.name),
      description: validateDescription(values.description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    basicMutation.mutate(changes);
  }

  return {
    viewProps: {
      status:
        knowledgeBaseId === null ? { kind: 'notFound' } : toLoadStatus(query, 'ナレッジの情報'),
      onReload: () => void query.refetch(),
      basic: values
        ? {
            name: values.name,
            description: values.description,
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
            onSave: save,
          }
        : null,
      archive: knowledgeBase
        ? {
            archived: knowledgeBase.is_archived,
            busy: archiveMutation.isPending,
            message: archiveMessage,
            onArchive: () => {
              setArchiveMessage(null);
              setConfirmArchive(true);
            },
            onUnarchive: () => {
              setArchiveMessage(null);
              archiveMutation.mutate(false);
            },
          }
        : null,
      confirm: confirmArchive
        ? {
            title: 'ナレッジをアーカイブする',
            message: KNOWLEDGE_BASE_ARCHIVE_CONFIRM_MESSAGE,
            confirmLabel: 'アーカイブする',
            danger: true,
            busy: archiveMutation.isPending,
            onConfirm: () => archiveMutation.mutate(true),
            onCancel: () => setConfirmArchive(false),
          }
        : null,
    },
    documents: knowledgeBase ? { knowledgeBaseId: knowledgeBase.id } : null,
  };
}
