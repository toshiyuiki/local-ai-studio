import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { parseRouteId } from '../../services/routing/routeParams';
import type { Model3dViewProps } from './Model3dView';
import { refreshProjectOf } from './model3dPresenterShared';
import { useModel3dDetail } from './useModel3dDetail';
import { useModel3dList } from './useModel3dList';
import { useModel3dScriptForm } from './useModel3dScriptForm';

export type Model3dPresenter = {
  /** 3D モデルが無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: Model3dViewProps;
};

// 3D モデルの画面の Presenter（18_screen_model3d.md）。
// プロジェクトと画面のアドレスを読み、区画のフック（台本の区画・詳細・一覧）をまとめる（06_frontend_architecture.md の「2.」）。
// 画面での確認は表示のためだけで、メンバー・機能・3D モデルの持ち主はサーバーが確かめる
export function useModel3dPresenter(): Model3dPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.model3d;
  const params = useParams();
  const queryClient = useQueryClient();

  // 詳細を開いているか（/model3d/:itemId）。ID の形が正しくないときは、見つからないとして扱う
  const itemParam = params.itemId;
  const itemId = parseRouteId(itemParam);

  const scriptForm = useModel3dScriptForm({ projectId, enabled });
  const detail = useModel3dDetail({
    projectId,
    enabled,
    itemParam,
    itemId,
    form: scriptForm.form,
    copyItemToForm: scriptForm.copyItemToForm,
  });
  const list = useModel3dList({ projectId, enabled, selectedItemId: itemId });

  // 読み込みが 403（3D モデルが無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = list.loadForbidden || detail.loadForbidden || scriptForm.loadForbidden;
  useEffect(() => {
    if (forbidden) refreshProjectOf(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  const title = featureInfo('model3d').label;
  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form: scriptForm.viewProps,
      detail: detail.viewProps,
      list: list.viewProps,
    },
  };
}
