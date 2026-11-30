import KnowledgeDocumentsSectionView from './KnowledgeDocumentsSectionView';
import type { KnowledgeDocumentsSectionProps } from './knowledgeDocuments';
import { useKnowledgeDocumentsPresenter } from './useKnowledgeDocumentsPresenter';

// ナレッジの詳細の「文書」の区画（Presenter と View をつなぐ）
export default function KnowledgeDocumentsSection(props: KnowledgeDocumentsSectionProps) {
  const { viewProps } = useKnowledgeDocumentsPresenter(props);
  return <KnowledgeDocumentsSectionView {...viewProps} />;
}
