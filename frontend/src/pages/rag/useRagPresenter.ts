import { useState } from 'react';
import { useParams } from 'react-router';
import {
  useConversationScreen,
  type ConversationScreen,
} from '../../components/conversation/useConversationScreen';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { RAG_CONVERSATIONS } from '../../services/conversation/conversationKinds';
import {
  chooseKnowledgeBase,
  knowledgeBaseBlock,
  knowledgeBaseLabel,
  knowledgeBaseOptions,
  toKnowledgeBaseId,
} from './ragModel';

// RAG チャットの画面の Presenter（13_screen_rag.md の「3.」）。
// 会話の画面の処理（送信・停止・アドレスの置き換えなど）はチャットと共通のフック（useConversationScreen）にあり、
// ここではナレッジ（新しい会話の選択欄、「ナレッジ：○○」、使えないときの表示）だけを決める。
// 画面での確認は表示のためだけで、メンバー・機能・会話の持ち主・ナレッジはサーバーが確かめる
export function useRagPresenter(): Omit<ConversationScreen, 'scope'> {
  const { project } = useProjectOutletContext();
  const knowledgeBases = project.knowledge_bases;
  const params = useParams();
  const isNew = params.conversationId === undefined;

  // 新しい会話で選んだナレッジ（選んでいなければ null で、先頭を使う）
  const [knowledgeChoice, setKnowledgeChoice] = useState<number | null>(null);
  const selected = chooseKnowledgeBase(knowledgeBases, knowledgeChoice);

  const { disabledViewProps, viewProps, renameDialog, scope } = useConversationScreen({
    project,
    api: RAG_CONVERSATIONS,
    // 使えるナレッジがないときは送れない（composerBlock）ため、0 が送られることはない
    createInput: selected?.id ?? 0,
    knowledgeBase:
      isNew && selected
        ? {
            options: knowledgeBaseOptions(knowledgeBases),
            value: String(selected.id),
            onChange: (value) => setKnowledgeChoice(toKnowledgeBaseId(value)),
          }
        : null,
    composerBlock: (detail) => knowledgeBaseBlock(knowledgeBases, detail, isNew),
    subtitle: knowledgeBaseLabel,
  });

  // ほかの会話・新しい会話へ移ったら、選んだナレッジを捨てる（入力・モデルの選択と同じ）
  const [choiceScope, setChoiceScope] = useState(scope);
  if (choiceScope !== scope) {
    setChoiceScope(scope);
    setKnowledgeChoice(null);
  }

  return { disabledViewProps, viewProps, renameDialog };
}
