import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { fetchImageLibrary, updateImageLibrary } from '../../../services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { ImageLibrary, ImageLibraryUpdate } from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateImageLibraryName,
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
import type { ImageLibraryDetailViewProps } from './ImageLibraryDetailView';
import {
  changedImageLibraryFields,
  IMAGE_LIBRARY_ARCHIVE_CONFIRM_MESSAGE,
  toImageLibraryDraft,
  type ImageLibraryDraft,
  type ImageLibraryFormField,
} from './imageLibraryForm';
import type { LibraryImagesSectionProps } from './libraryImages';

type ImageLibraryDetailPresenter = {
  viewProps: ImageLibraryDetailViewProps;
  /** 「画像」の区画に渡す値（画像ライブラリを読み込めていないときは null） */
  images: LibraryImagesSectionProps | null;
};

// 画像ライブラリの詳細・変更・アーカイブの Presenter（16_screen_image_search.md の「3.」。ナレッジの詳細と同じ）
export function useImageLibraryDetailPresenter(): ImageLibraryDetailPresenter {
  const params = useParams();
  const libraryId = parseRouteId(params.libraryId);
  const id = libraryId ?? 0;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: adminQueryKeys.imageLibrary(id),
    queryFn: () => fetchImageLibrary(id),
    enabled: libraryId !== null,
  });
  const library = query.data ?? null;

  // 基本の情報の入力（null のときは、サーバーの値をそのまま表示する）
  const [draft, setDraft] = useState<ImageLibraryDraft | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ImageLibraryFormField>>({});
  const [basicMessage, setBasicMessage] = useState<FormMessage | null>(null);
  const [archiveMessage, setArchiveMessage] = useState<FormMessage | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  /** 画像ライブラリを変えたあと：詳細に結果を反映し、関係する一覧を最新にする */
  async function afterUpdate(updated: ImageLibrary) {
    queryClient.setQueryData(adminQueryKeys.imageLibrary(updated.id), updated);
    // プロジェクトの画面（GET /api/projects/{id}）の image_libraries（名前・アーカイブ）を古いまま使わないよう、キャッシュを消す
    queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    // プロジェクトの詳細の「利用できる画像ライブラリ」（名前・アーカイブ済みか）を、次に開いたときに取り直す
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.projects });
    // 画像ライブラリの一覧（名前・状態）を取り直す（画像の一覧は変わらないので、一覧だけ）
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.imageLibraries, exact: true });
  }

  const basicMutation = useMutation({
    mutationFn: (body: ImageLibraryUpdate) => updateImageLibrary(id, body),
    onSuccess: async (updated) => {
      setDraft(null);
      setBasicMessage(successMessage('保存しました'));
      await afterUpdate(updated);
    },
    onError: (error) => setBasicMessage(errorMessage(toMutationErrorMessage(error, '保存'))),
  });

  const archiveMutation = useMutation({
    mutationFn: (archived: boolean) => updateImageLibrary(id, { is_archived: archived }),
    onSuccess: async (updated) => {
      setArchiveMessage(archiveSuccessMessage(updated.is_archived));
      await afterUpdate(updated);
    },
    onError: (error, archived) => setArchiveMessage(archiveErrorMessage(error, archived)),
    onSettled: () => setConfirmArchive(false),
  });

  const values = draft ?? (library ? toImageLibraryDraft(library) : null);
  const changes = library && values ? changedImageLibraryFields(library, values) : {};
  const hasChanges = Object.keys(changes).length > 0;

  function updateDraft(patch: Partial<ImageLibraryDraft>) {
    if (!values) return;
    setDraft({ ...values, ...patch });
    setBasicMessage(null);
  }

  function save() {
    if (!values || basicMutation.isPending || !hasChanges) return;
    const errors = collectErrors<ImageLibraryFormField>({
      name: validateImageLibraryName(values.name),
      description: validateDescription(values.description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    basicMutation.mutate(changes);
  }

  return {
    viewProps: {
      status:
        libraryId === null ? { kind: 'notFound' } : toLoadStatus(query, '画像ライブラリの情報'),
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
      archive: library
        ? {
            archived: library.is_archived,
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
            title: '画像ライブラリをアーカイブする',
            message: IMAGE_LIBRARY_ARCHIVE_CONFIRM_MESSAGE,
            confirmLabel: 'アーカイブする',
            danger: true,
            busy: archiveMutation.isPending,
            onConfirm: () => archiveMutation.mutate(true),
            onCancel: () => setConfirmArchive(false),
          }
        : null,
    },
    images: library ? { libraryId: library.id } : null,
  };
}
