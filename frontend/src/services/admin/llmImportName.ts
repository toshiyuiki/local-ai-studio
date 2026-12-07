// LLM の取り込みのモデル名（12_screen_chat.md の「8.」、21_api_llm_chat.md の「9.」）の Model

/** モデル名の最大の文字数（タグを付けたあとの名前。backend の LLM_MODEL_NAME_MAX_LENGTH と同じ） */
export const LLM_MODEL_NAME_MAX_LENGTH = 200;

/** タグを付けなかったときに backend が付けるタグ（Ollama と同じ） */
export const DEFAULT_MODEL_TAG = ':latest';

/** モデル名の決まりに合わないときの文言（backend の 422 と同じ） */
export const MODEL_NAME_RULE_MESSAGE =
  'モデル名は、英小文字・数字・「.」「_」「-」で入力してください（「:」のあとにタグを付けられます）';

/** タグを付けたあとに長すぎるときの文言（backend の 422 と同じ） */
export const MODEL_NAME_TOO_LONG_MESSAGE = `モデル名は、タグ（付けないときは「${DEFAULT_MODEL_TAG}」）を含めて ${LLM_MODEL_NAME_MAX_LENGTH} 文字以内にしてください`;

// 英小文字・数字・「.」「_」「-」（先頭は英小文字か数字）。後ろに「:」とタグ（同じ文字）を 1 つ付けられる
const MODEL_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*(:[a-z0-9][a-z0-9._-]*)?$/;

/**
 * ファイル名から、モデル名の案を作る。
 * 拡張子 .gguf を除き、英大文字を小文字にし、使えない文字を「-」にし、先頭の英数字でない文字を除き、
 * 「:latest」を付けても 200 文字に収まる長さ（193 文字）までにする。空になったら「model」
 * @example suggestModelName('SmolLM2-360M-Instruct-Q4_K_M.gguf') // 'smollm2-360m-instruct-q4_k_m'
 */
export function suggestModelName(fileName: string): string {
  const name = fileName
    .replace(/\.gguf$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, LLM_MODEL_NAME_MAX_LENGTH - DEFAULT_MODEL_TAG.length);
  return name || 'model';
}

/**
 * モデル名を確かめる（backend と同じ決まり）。合わなければエラーの文言、合えば undefined
 */
export function validateImportModelName(value: string): string | undefined {
  if (!MODEL_NAME_PATTERN.test(value)) return MODEL_NAME_RULE_MESSAGE;
  const tagged = value.includes(':') ? value : value + DEFAULT_MODEL_TAG;
  if (tagged.length > LLM_MODEL_NAME_MAX_LENGTH) return MODEL_NAME_TOO_LONG_MESSAGE;
  return undefined;
}
