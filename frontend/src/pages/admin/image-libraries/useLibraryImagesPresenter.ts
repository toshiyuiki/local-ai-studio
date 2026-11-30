import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  deleteLibraryImage,
  fetchLibraryImages,
  retryLibraryImage,
} from '../../../services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { LibraryImage } from '../../../services/admin/types';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import type { ImageUploadDialogProps } from './imageUploadDialogProps';
import {
  deleteLibraryImageConfirmMessage,
  hasInProgressImages,
  LIBRARY_IMAGES_POLL_INTERVAL_MS,
  libraryImagesSummaryText,
  toLibraryImageItem,
  type LibraryImageItem,
  type LibraryImagesSectionProps,
} from './libraryImages';
import type { LibraryImagesSectionViewProps } from './LibraryImagesSectionView';

type LibraryImagesPresenter = {
  viewProps: LibraryImagesSectionViewProps;
  /** 画像の追加のダイアログに渡す値（閉じているときは null） */
  uploadDialog: ImageUploadDialogProps | null;
};

// 画像ライブラリの詳細の「画像」の区画の Presenter（16_screen_image_search.md の「3.」の「画像の一覧」）
export function useLibraryImagesPresenter({
  libraryId,
}: LibraryImagesSectionProps): LibraryImagesPresenter {
  const queryClient = useQueryClient();
  const imagesQuery = useQuery({
    queryKey: adminQueryKeys.libraryImages(libraryId),
    queryFn: () => fetchLibraryImages(libraryId),
    // 待機中・処理中の画像がある間だけ、3 秒ごとに取り直す（特徴を作る進み具合を表示するため）
    refetchInterval: (query) =>
      hasInProgressImages(query.state.data) ? LIBRARY_IMAGES_POLL_INTERVAL_MS : false,
  });
  const images = imagesQuery.data ?? [];

  const [message, setMessage] = useState<FormMessage | null>(null);
  const [deleting, setDeleting] = useState<LibraryImage | null>(null);
  const [previewing, setPreviewing] = useState<LibraryImageItem | null>(null);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);

  /** 画像の登録・削除のあと：画像の一覧と、画像ライブラリの情報（画像数）・一覧を取り直す */
  function refreshAfterImageChange() {
    // 前の部分が一致するため、この画像ライブラリの詳細・画像と、画像ライブラリの一覧をまとめて取り直す
    return queryClient.invalidateQueries({ queryKey: adminQueryKeys.imageLibraries });
  }

  const deleteMutation = useMutation({
    mutationFn: (image: LibraryImage) => deleteLibraryImage(libraryId, image.id),
    onSuccess: async (_, image) => {
      setMessage(successMessage(`「${image.name}」を削除しました`));
      await refreshAfterImageChange();
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '削除')));
      // 画像がすでにない（404）ときなどに、今の一覧を表示する
      void imagesQuery.refetch();
    },
    onSettled: () => setDeleting(null),
  });

  const retryMutation = useMutation({
    mutationFn: (imageId: number) => retryLibraryImage(libraryId, imageId),
    onSuccess: async () => {
      // 待機中に戻った画像を表示し、取り直しを始める
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.libraryImages(libraryId) });
    },
    onError: (error) => {
      // 409（エラーでない画像）などは、API のメッセージを出し、今の一覧を取り直す
      setMessage(errorMessage(toMutationErrorMessage(error, 'やり直し')));
      void imagesQuery.refetch();
    },
  });

  const items = images.map((image) => toLibraryImageItem(libraryId, image));

  return {
    viewProps: {
      status: toLoadStatus(imagesQuery, '画像の一覧'),
      summary: libraryImagesSummaryText(images),
      items,
      message,
      retrying: retryMutation.isPending,
      onReload: () => void imagesQuery.refetch(),
      onAdd: () => {
        setMessage(null);
        setUploadDialogOpen(true);
      },
      onDelete: (imageId) => {
        const image = images.find((item) => item.id === imageId);
        if (!image) return;
        setMessage(null);
        setDeleting(image);
      },
      onRetry: (imageId) => {
        if (retryMutation.isPending) return;
        setMessage(null);
        retryMutation.mutate(imageId);
      },
      onPreview: (imageId) => setPreviewing(items.find((item) => item.id === imageId) ?? null),
      preview: previewing
        ? { name: previewing.name, src: previewing.originalUrl, onClose: () => setPreviewing(null) }
        : null,
      confirm: deleting
        ? {
            title: '画像を削除する',
            message: deleteLibraryImageConfirmMessage(deleting.name),
            confirmLabel: '削除する',
            danger: true,
            busy: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutate(deleting),
            onCancel: () => {
              if (!deleteMutation.isPending) setDeleting(null);
            },
          }
        : null,
    },
    uploadDialog: uploadDialogOpen
      ? {
          libraryId,
          onClose: () => setUploadDialogOpen(false),
          onUploaded: () => void refreshAfterImageChange(),
          onFinished: (succeeded) => {
            setUploadDialogOpen(false);
            setMessage(successMessage(`${succeeded} 枚を登録しました`));
          },
        }
      : null,
  };
}
