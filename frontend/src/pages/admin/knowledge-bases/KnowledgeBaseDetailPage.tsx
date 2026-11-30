import { useParams } from 'react-router';
import KnowledgeBaseDetailView from './KnowledgeBaseDetailView';
import KnowledgeDocumentsSection from './KnowledgeDocumentsSection';
import { useKnowledgeBaseDetailPresenter } from './useKnowledgeBaseDetailPresenter';

function KnowledgeBaseDetailContent() {
  const { viewProps, documents } = useKnowledgeBaseDetailPresenter();
  return (
    <KnowledgeBaseDetailView
      {...viewProps}
      documentsSection={documents && <KnowledgeDocumentsSection {...documents} />}
    />
  );
}

// ナレッジの詳細・変更・文書・アーカイブ（/admin/knowledge-bases/:knowledgeBaseId）。
// ほかのナレッジの詳細へ移ったときに入力や登録の結果が残らないように、ナレッジごとに作り直す
export default function KnowledgeBaseDetailPage() {
  const { knowledgeBaseId } = useParams();
  return <KnowledgeBaseDetailContent key={knowledgeBaseId} />;
}
