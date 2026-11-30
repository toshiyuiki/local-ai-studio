import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../contexts/AuthContext';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { projectQueryKeys } from '../../../services/projects/queryKeys';

/**
 * プロジェクトの変更・アーカイブ、メンバーの追加・削除のあとに、関係するデータを最新にする関数を返す
 * （11_screen_user_project.md の「2.」「11.」）。
 * プロジェクトの管理の Presenter で共通に使う。返す Promise は、プロジェクトの一覧・詳細・メンバーを
 * 取り直し終えたときに解決する
 */
export function useRefreshAfterProjectChange(): () => Promise<void> {
  const queryClient = useQueryClient();
  const { refreshMe } = useAuth();

  return async () => {
    // ユーザーの詳細の「参加しているプロジェクト」（名称・状態）を取り直す
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.users });
    // 自分自身を追加・削除したときのため、ヘッダーのプロジェクトの一覧を最新にする
    void refreshMe();
    // プロジェクトの画面（GET /api/projects/{id}）のキャッシュも消し、古い機能・メンバーの情報で描画しないようにする
    queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    // プロジェクトの一覧・詳細・メンバー（メンバー数を含む）を取り直す
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.projects });
  };
}
