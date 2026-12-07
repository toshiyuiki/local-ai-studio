import LlmImportSection from './LlmImportSection';
import LlmModelListView from './LlmModelListView';
import { useLlmModelListPresenter } from './useLlmModelListPresenter';

// LLM の一覧（/admin/llm-models）。表の下に「ファイルから取り込む」の区画を置く
export default function LlmModelListPage() {
  const { viewProps, onImported } = useLlmModelListPresenter();
  return (
    <LlmModelListView {...viewProps} importSection={<LlmImportSection onImported={onImported} />} />
  );
}
