import type { AdminLlmModel } from '../../../services/admin/types';

// LLM の一覧の画面の Model（文言。12_screen_chat.md の「8.」）

/** 削除の確認の文言。許可しているプロジェクトがあれば、許可が残ることも伝える */
export function deleteLlmModelConfirmMessage(model: AdminLlmModel): string {
  const base = `「${model.name}」を Ollama から削除しますか？元に戻せません。`;
  if (model.project_count === 0) return base;
  return `${base}${model.project_count} 個のプロジェクトで許可しています。許可は残るので、プロジェクトの詳細で外してください。`;
}

/** 取り込めたときのお知らせ（プロジェクトで許可して使うことも伝える） */
export function importedLlmModelMessage(name: string): string {
  return `「${name}」を取り込みました。プロジェクトの詳細の「利用できる LLM」で許可すると、メンバーが使えます。`;
}
