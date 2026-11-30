import KnowledgeBaseCreateDialog from './KnowledgeBaseCreateDialog';
import KnowledgeBaseListView from './KnowledgeBaseListView';
import { useKnowledgeBaseListPresenter } from './useKnowledgeBaseListPresenter';

// ナレッジの一覧（/admin/knowledge-bases）
export default function KnowledgeBaseListPage() {
  const { viewProps, createDialogOpen, closeCreateDialog, handleCreated } =
    useKnowledgeBaseListPresenter();
  return (
    <>
      <KnowledgeBaseListView {...viewProps} />
      {createDialogOpen && (
        <KnowledgeBaseCreateDialog onClose={closeCreateDialog} onCreated={handleCreated} />
      )}
    </>
  );
}
