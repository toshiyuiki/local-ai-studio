import { useQuery } from '@tanstack/react-query';
import { fetchImageModels, fetchLoras } from '../../../services/admin/imageModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { toComfyUILoadStatus } from '../loadStatus';
import type { ImageModelListViewProps } from './ImageModelListView';

// 画像生成モデル・LoRA の一覧の Presenter（14_screen_image.md の「2.」）。
// 2つの表は別々に取得し、片方が失敗しても、もう片方は表示する
export function useImageModelListPresenter(): { viewProps: ImageModelListViewProps } {
  const imageModelsQuery = useQuery({
    queryKey: adminQueryKeys.imageModels,
    queryFn: fetchImageModels,
  });
  const lorasQuery = useQuery({ queryKey: adminQueryKeys.loras, queryFn: fetchLoras });

  return {
    viewProps: {
      imageModels: {
        status: toComfyUILoadStatus(imageModelsQuery, '画像生成モデルの一覧'),
        rows: (imageModelsQuery.data ?? []).map((model) => ({
          name: model.name,
          projectCount: model.project_count,
        })),
        onReload: () => void imageModelsQuery.refetch(),
      },
      loras: {
        status: toComfyUILoadStatus(lorasQuery, 'LoRA の一覧'),
        rows: (lorasQuery.data ?? []).map((lora) => ({
          name: lora.name,
          projectCount: lora.project_count,
        })),
        onReload: () => void lorasQuery.refetch(),
      },
    },
  };
}
