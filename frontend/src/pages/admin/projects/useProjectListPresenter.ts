import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { archivedLabel } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { fetchAdminProjects } from '../../../services/admin/projectsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminProject } from '../../../services/admin/types';
import { featureLabels } from '../../../services/projects/features';
import { toLoadStatus } from '../loadStatus';
import type { ProjectListViewProps } from './ProjectListView';

type ProjectListPresenter = {
  viewProps: ProjectListViewProps;
  /** 追加のダイアログを開いているか */
  createDialogOpen: boolean;
  /** 追加のダイアログを閉じる（入力は捨てる） */
  closeCreateDialog: () => void;
  /** 追加できたときに呼ぶ（作ったプロジェクトの詳細へ移る） */
  handleCreated: (project: AdminProject) => void;
};

// プロジェクトの一覧の Presenter（11_screen_user_project.md の「6.」）
export function useProjectListPresenter(): ProjectListPresenter {
  const query = useQuery({ queryKey: adminQueryKeys.projects, queryFn: fetchAdminProjects });
  const navigate = useNavigate();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const projects = (query.data ?? []).filter((project) => includeArchived || !project.is_archived);

  return {
    viewProps: {
      status: toLoadStatus(query, 'プロジェクトの一覧'),
      rows: projects.map((project) => ({
        id: project.id,
        name: project.name,
        features: featureLabels(project.features),
        memberCount: project.member_count,
        status: archivedLabel(project.is_archived),
        createdAt: formatDateTime(project.created_at),
        detailPath: `/admin/projects/${project.id}`,
      })),
      includeArchived,
      onIncludeArchivedChange: setIncludeArchived,
      onReload: () => void query.refetch(),
      onAdd: () => setCreateDialogOpen(true),
    },
    createDialogOpen,
    closeCreateDialog: () => setCreateDialogOpen(false),
    // 続けてメンバーを追加できるように、作ったプロジェクトの詳細へ移る
    handleCreated: (project) => navigate(`/admin/projects/${project.id}`),
  };
}
