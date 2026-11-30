import ProjectCreateDialog from './ProjectCreateDialog';
import ProjectListView from './ProjectListView';
import { useProjectListPresenter } from './useProjectListPresenter';

// プロジェクトの一覧（/admin/projects）
export default function ProjectListPage() {
  const { viewProps, createDialogOpen, closeCreateDialog, handleCreated } =
    useProjectListPresenter();
  return (
    <>
      <ProjectListView {...viewProps} />
      {createDialogOpen && (
        <ProjectCreateDialog onClose={closeCreateDialog} onCreated={handleCreated} />
      )}
    </>
  );
}
