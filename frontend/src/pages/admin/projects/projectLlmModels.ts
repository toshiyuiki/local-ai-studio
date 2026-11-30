// プロジェクトの詳細の「利用できる LLM」の区画で使う Model（12_screen_chat.md の「2.」）

/** LLM のチェックボックス 1つ分の元になる値 */
export type LlmModelOption = {
  name: string;
  /** 許可しているが、Ollama にない */
  missing: boolean;
};

/**
 * チェックボックスに並べる LLM を作る（名前の順）
 * @param ollamaNames Ollama にある LLM の名前。取得できないときは null（許可している LLM だけを並べる）
 * @param allowedNames 許可している LLM の名前
 */
export function toLlmModelOptions(
  ollamaNames: readonly string[] | null,
  allowedNames: readonly string[],
): LlmModelOption[] {
  const available = new Set(ollamaNames ?? []);
  const names = new Set([...(ollamaNames ?? []), ...allowedNames]);
  return [...names]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => ({ name, missing: ollamaNames !== null && !available.has(name) }));
}

/**
 * チャットと RAG の両方が無効なプロジェクトで出す注意
 * （RAG でも LLM を使うため、どちらかが有効なら出さない。13_screen_rag.md の「2.」）
 */
export const CHAT_AND_RAG_DISABLED_NOTICE =
  'チャットと RAG が無効のため、メンバーはこの LLM を使えません';

/** Ollama の一覧を取得できないときの注意 */
export const OLLAMA_UNAVAILABLE_NOTICE = 'Ollama に接続できません。許可を外すことだけができます';

/** 「利用できる LLM」の区画に渡す値 */
export type ProjectLlmModelsSectionProps = {
  projectId: number;
  /** プロジェクトでチャットが有効か（保存済みの値） */
  chatEnabled: boolean;
  /** プロジェクトで RAG が有効か（保存済みの値） */
  ragEnabled: boolean;
};
