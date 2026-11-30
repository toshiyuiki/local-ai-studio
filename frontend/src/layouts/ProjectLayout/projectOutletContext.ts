import { useOutletContext } from 'react-router';
import type { ProjectResponse } from '../../services/projects/types';

/** ProjectLayout が、その下の画面（機能の画面）に渡す値 */
export type ProjectOutletContext = {
  /** 取得したプロジェクトの情報（有効な機能など） */
  project: ProjectResponse;
};

/** ProjectLayout が取得したプロジェクトの情報を読む（/projects/:projectId の下の画面の Presenter で使う） */
export function useProjectOutletContext(): ProjectOutletContext {
  return useOutletContext<ProjectOutletContext>();
}
