import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { archivedLabel } from '../../../services/admin/format';
import { fetchImageLibraries } from '../../../services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { ImageLibrary } from '../../../services/admin/types';
import { formatDateTime } from '../../../services/text/dateTime';
import { toLoadStatus } from '../loadStatus';
import { imageLibraryPath } from './imageLibraryForm';
import type { ImageLibraryListViewProps } from './ImageLibraryListView';

type ImageLibraryListPresenter = {
  viewProps: ImageLibraryListViewProps;
  /** 追加のダイアログを開いているか */
  createDialogOpen: boolean;
  /** 追加のダイアログを閉じる（入力は捨てる） */
  closeCreateDialog: () => void;
  /** 追加できたときに呼ぶ（作った画像ライブラリの詳細へ移る） */
  handleCreated: (library: ImageLibrary) => void;
};

// 画像ライブラリの一覧の Presenter（16_screen_image_search.md の「3.」。ナレッジの一覧と同じ）
export function useImageLibraryListPresenter(): ImageLibraryListPresenter {
  const query = useQuery({ queryKey: adminQueryKeys.imageLibraries, queryFn: fetchImageLibraries });
  const navigate = useNavigate();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  // API が ID の順で返すので、その順のまま並べる
  const libraries = (query.data ?? []).filter((library) => includeArchived || !library.is_archived);

  return {
    viewProps: {
      status: toLoadStatus(query, '画像ライブラリの一覧'),
      rows: libraries.map((library) => ({
        id: library.id,
        name: library.name,
        imageCount: library.image_count,
        projectCount: library.project_count,
        status: archivedLabel(library.is_archived),
        createdAt: formatDateTime(library.created_at),
        detailPath: imageLibraryPath(library.id),
      })),
      includeArchived,
      onIncludeArchivedChange: setIncludeArchived,
      onReload: () => void query.refetch(),
      onAdd: () => setCreateDialogOpen(true),
    },
    createDialogOpen,
    closeCreateDialog: () => setCreateDialogOpen(false),
    // 続けて画像を登録できるように、作った画像ライブラリの詳細へ移る
    handleCreated: (library) => navigate(imageLibraryPath(library.id)),
  };
}
