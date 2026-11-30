import LlmModelListView from './LlmModelListView';
import { useLlmModelListPresenter } from './useLlmModelListPresenter';

// LLM の一覧（/admin/llm-models）
export default function LlmModelListPage() {
  const { viewProps } = useLlmModelListPresenter();
  return <LlmModelListView {...viewProps} />;
}
