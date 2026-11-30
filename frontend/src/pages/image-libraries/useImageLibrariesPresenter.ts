import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { fetchProjectLibraryImages } from '../../services/imageSearch/imageSearchApi';
import {
  NO_IMAGE_LIBRARY_MESSAGE,
  chooseImageLibrary,
  imageLibraryOptions,
  toImageLibraryId,
} from '../../services/imageSearch/librarySelection';
import { imageSearchQueryKeys } from '../../services/imageSearch/queryKeys';
import {
  FEATURE_DISABLED_MESSAGE,
  IMAGE_LIBRARIES_LABEL,
  hasImageLibraries,
} from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import type { ImageLibrariesViewProps } from './ImageLibrariesView';
import {
  EMPTY_IMAGES_MESSAGE,
  imagesCountText,
  libraryDescription,
  shouldRefetchProject,
  toProjectLibraryImageItem,
  toLibraryImagesLoadStatus,
} from './imageLibrariesModel';

/** 元の画像を大きく表示している画像（どのライブラリの画像か） */
type PreviewTarget = {
  libraryId: number;
  imageId: number;
};

/** 画面の状態（ほかのプロジェクトへ移ったら、まとめて捨てる） */
type ImageLibrariesUiState = {
  /** 選んだライブラリ（選んでいなければ null。画面のアドレスには入れない） */
  libraryChoice: number | null;
  preview: PreviewTarget | null;
};

const INITIAL_UI: ImageLibrariesUiState = { libraryChoice: null, preview: null };

export type ImageLibrariesPresenter = {
  /** 画像検索が無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: ImageLibrariesViewProps;
};

// 画像ライブラリの画面の Presenter（16_screen_image_search.md の「8.」）。
// ライブラリの選択と、画像の一覧（ライブラリごとに TanStack Query でキャッシュする）・元の画像のダイアログを扱う。
// 画面での確認は表示のためだけで、メンバー・画像検索の有効・ライブラリの割り当てはサーバーが確かめる
export function useImageLibrariesPresenter(): ImageLibrariesPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  // 左のメニューの「画像ライブラリ」と同じ条件（画像検索が有効なプロジェクトだけ）
  const enabled = hasImageLibraries(project.features);
  const libraries = project.image_libraries;
  const queryClient = useQueryClient();

  const [ui, setUi] = useState<ImageLibrariesUiState>(INITIAL_UI);

  // ほかのプロジェクトへ移ったら、選んだライブラリとダイアログを捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setUi(INITIAL_UI);
  }

  const library = chooseImageLibrary(libraries, ui.libraryChoice);
  const libraryId = library?.id ?? null;

  const imagesQuery = useQuery({
    queryKey: imageSearchQueryKeys.libraryImages(projectId, libraryId ?? 0),
    queryFn: () => fetchProjectLibraryImages(projectId, libraryId ?? 0),
    // 画像検索が無効なとき・ライブラリを選んでいないときは呼ばない
    enabled: enabled && libraryId !== null,
  });

  // 読み込みが 404・403 なら、プロジェクトの情報を取り直す
  // （404 は選択肢を最新にし、403 は「この機能はこのプロジェクトでは使えません」の表示に変える）
  const refetchProject = libraryId !== null && shouldRefetchProject(imagesQuery.error);
  useEffect(() => {
    if (refetchProject) {
      void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
    }
  }, [refetchProject, libraryId, projectId, queryClient]);

  const images = imagesQuery.data ?? [];
  const items = images.map((image) => toProjectLibraryImageItem(projectId, image));
  // ダイアログは、開いたライブラリが今も選ばれていて、その画像が一覧にあるときだけ出す
  const previewItem =
    ui.preview && ui.preview.libraryId === libraryId
      ? items.find((item) => item.id === ui.preview?.imageId)
      : undefined;

  return {
    disabledViewProps: enabled
      ? null
      : { title: IMAGE_LIBRARIES_LABEL, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title: IMAGE_LIBRARIES_LABEL,
      library:
        libraries.length > 0
          ? {
              options: imageLibraryOptions(libraries, library),
              value: library ? String(library.id) : '',
              onChange: (value) => {
                const id = toImageLibraryId(value);
                if (id === libraryId) return;
                setUi({ libraryChoice: id, preview: null });
              },
              description: library ? libraryDescription(library) : null,
            }
          : null,
      noLibraryMessage: NO_IMAGE_LIBRARY_MESSAGE,
      images:
        library !== null
          ? {
              status: toLibraryImagesLoadStatus(imagesQuery),
              countText: imagesCountText(images.length),
              items,
              emptyMessage: EMPTY_IMAGES_MESSAGE,
              onReload: () => void imagesQuery.refetch(),
              onPreview: (imageId) =>
                setUi((state) => ({ ...state, preview: { libraryId: library.id, imageId } })),
            }
          : null,
      preview: previewItem
        ? {
            name: previewItem.name,
            sizeText: previewItem.sizeText,
            originalUrl: previewItem.originalUrl,
            onClose: () => setUi((state) => ({ ...state, preview: null })),
          }
        : null,
    },
  };
}
