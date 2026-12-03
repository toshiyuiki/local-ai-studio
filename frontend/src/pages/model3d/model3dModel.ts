import { ApiError } from '../../api/client';
import { ClipboardError } from '../../services/clipboard/clipboard';
import type { Model3dItem, Model3dItemCreateRequest } from '../../services/model3d/types';
import { countChars } from '../../services/text/charCount';
import { formatCount } from '../../services/text/countFormat';

// 3D モデルの画面だけで使う Model（18_screen_model3d.md の「3.」「4.」）。
// 入力の確認、寸法・数値の表示、ダウンロードのファイル名、部品の数の知らせ、エラーの文言。React に依存しない

/** 名前の最大の文字数（26_api_model3d.md の「4.」の作成） */
export const TITLE_MAX_LENGTH = 100;

/** 台本の最大の文字数 */
export const SCRIPT_MAX_LENGTH = 20000;

/** 台本の区画の上の使い方の説明 */
export const SCRIPT_HELP =
  '外部の LLM（ChatGPT・Claude など）に作りたい形を伝え、書いてもらった台本を貼り付けます。' +
  '最初に『LLM 用の説明をコピー』の内容を LLM に貼ってください';

/** 名前が空のときの表示 */
export const NO_TITLE = '（名前なし）';

/** 一覧がないときの文言 */
export const EMPTY_ITEMS_MESSAGE = 'まだ 3D モデルを作っていません';

/** ない・見られない 3D モデルを開いたときの文言 */
export const NOT_FOUND_MESSAGE = '3D モデルが見つかりません';

/** 削除の確認の文言 */
export const DELETE_CONFIRM_MESSAGE = 'この 3D モデルを削除します';

/** 台本を入力欄に写すときの確認の文言（入力中の内容があるとき） */
export const REPLACE_CONFIRM_MESSAGE = '入力中の台本を置き換えます';

/** LLM 用の説明を写せたときのお知らせ */
export const GUIDE_COPIED_MESSAGE = 'LLM 用の説明をコピーしました';

/** エラーのメッセージを写せたときのお知らせ */
export const ERROR_COPIED_MESSAGE = 'エラーのメッセージをコピーしました';

/** クリップボードに写せなかったときのお知らせ */
export const CLIPBOARD_FAILED_MESSAGE = 'クリップボードに写せませんでした';

/** forma-runner に接続できないとき（503）の文言（26_api_model3d.md の「5.」） */
export const SERVICE_UNAVAILABLE_MESSAGE = '3D モデルを作るサービスに接続できません';

/** 台本の区画の入力 */
export type ScriptForm = {
  title: string;
  script: string;
};

export const INITIAL_SCRIPT_FORM: ScriptForm = { title: '', script: '' };

/** 台本の区画の確認の理由（問題がなければ null） */
export type ScriptFormErrors = {
  title: string | null;
  script: string | null;
};

export const NO_SCRIPT_FORM_ERRORS: ScriptFormErrors = { title: null, script: null };

/** 台本の区画の確認の結果 */
export type ScriptFormCheck = {
  errors: ScriptFormErrors;
  /** 送る本文（確認の理由があれば null） */
  request: Model3dItemCreateRequest | null;
};

/**
 * 名前を確かめる（前後の空白を除いて 0〜100 文字。backend も前後の空白を除く）。
 * 作成と名前の変更で共通。問題がなければ null
 */
export function validateModel3dTitle(title: string): string | null {
  if (countChars(title.trim()) > TITLE_MAX_LENGTH) {
    return `名前は ${TITLE_MAX_LENGTH} 文字以内で入力してください`;
  }
  return null;
}

/** 台本を確かめる（1〜20,000 文字、空白だけでない）。問題がなければ null */
function validateScript(script: string): string | null {
  if (script.trim() === '') return '台本を入力してください';
  if (countChars(script) > SCRIPT_MAX_LENGTH) {
    return `台本は ${formatCount(SCRIPT_MAX_LENGTH)} 文字以内で入力してください`;
  }
  return null;
}

/** 台本の区画を確かめ、送る本文を作る（名前は前後の空白を除く。台本はそのまま送る） */
export function checkScriptForm(form: ScriptForm): ScriptFormCheck {
  const errors: ScriptFormErrors = {
    title: validateModel3dTitle(form.title),
    script: validateScript(form.script),
  };
  const ok = errors.title === null && errors.script === null;
  return {
    errors,
    request: ok ? { title: form.title.trim(), script: form.script } : null,
  };
}

/** 台本の文字数の表示（「1,234 / 20,000 文字」） */
export function formatScriptLength(script: string): string {
  return `${formatCount(countChars(script))} / ${formatCount(SCRIPT_MAX_LENGTH)} 文字`;
}

/** 名前の表示（空なら「（名前なし）」） */
export function displayTitle(title: string): string {
  return title === '' ? NO_TITLE : title;
}

/**
 * 寸法の表示（size はメートルの x・y・z）。
 * ふだんは cm で小数第 1 位まで（「11.6 × 8.0 × 10.0 cm」）。1m 以上の辺があれば m で小数第 2 位まで（「1.20 × 0.50 × 0.30 m」）
 */
export function formatSize(size: readonly number[]): string {
  if (size.some((value) => value >= 1)) {
    return `${size.map((value) => value.toFixed(2)).join(' × ')} m`;
  }
  return `${size.map((value) => (value * 100).toFixed(1)).join(' × ')} cm`;
}

/** 数値の表示（「11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms」） */
export function formatModel3dStats(
  item: Pick<Model3dItem, 'size' | 'vertex_count' | 'face_count' | 'elapsed_ms'>,
): string {
  return [
    formatSize(item.size),
    `頂点 ${formatCount(item.vertex_count)}`,
    `面 ${formatCount(item.face_count)}`,
    `${formatCount(item.elapsed_ms)}ms`,
  ].join(' / ');
}

/** 部品の数の知らせ（2 以上のときだけ。1 以下は null） */
export function componentsWarning(components: number): string | null {
  if (components < 2) return null;
  return (
    `部品が ${formatCount(components)} 個に分かれています。` +
    'つながっていない部品があります（離れた部品は浮いたままになります）。' +
    '意図したものでなければ、部品が重なるように台本を直してください'
  );
}

/** ファイル名に使えない文字（\ / : * ? " < > |） */
const INVALID_FILE_NAME_CHARS = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);

/** ファイル名に使えない文字か（上の記号と、制御文字 U+0000〜U+001F・U+007F） */
function isInvalidFileNameChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return INVALID_FILE_NAME_CHARS.has(char) || code <= 0x1f || code === 0x7f;
}

/**
 * ダウンロードのファイル名（「マグカップ.glb」）。
 * ファイル名に使えない文字（記号・制御文字）は「_」にし、末尾の「.」と空白は取り除く（Windows で保存できないため）。
 * 名前が空（取り除いて空になったときも）なら「model3d-（ID）」
 */
export function downloadFileName(
  item: Pick<Model3dItem, 'id' | 'title'>,
  extension: 'glb' | 'stl',
): string {
  const replaced = Array.from(item.title, (char) => (isInvalidFileNameChar(char) ? '_' : char))
    .join('')
    .replace(/[.\s]+$/u, '');
  const base = replaced === '' ? `model3d-${item.id}` : replaced;
  return `${base}.${extension}`;
}

/**
 * 台本を入力欄に写すときに、確認のダイアログを出すか
 * （入力中の内容があり、写す内容と違うとき。空のときや同じ内容のときは、確認せずに写す）
 */
export function shouldConfirmReplace(
  form: ScriptForm,
  item: Pick<Model3dItem, 'title' | 'script'>,
): boolean {
  if (form.title === '' && form.script === '') return false;
  return form.title !== item.title || form.script !== item.script;
}

/** 「作る」のエラーのときにすること（18_screen_model3d.md の「3.」の「作る」） */
export type CreateErrorAction = {
  /** 台本のエラー（400。警告の色で出し、横に「コピー」を置く。なければ null） */
  scriptError: string | null;
  /** そのほかのエラー（なければ null） */
  sendError: string | null;
  /** プロジェクトの情報を取り直すか（403。3D モデルが無効になった） */
  refetchProject: boolean;
};

/** 「作る」のエラーを、画面ですることに変える */
export function toCreateErrorAction(error: unknown): CreateErrorAction {
  const none: CreateErrorAction = { scriptError: null, sendError: null, refetchProject: false };
  if (!(error instanceof ApiError)) {
    return { ...none, sendError: '3D モデルを作れませんでした（サーバーに接続できませんでした）' };
  }
  switch (error.status) {
    case 400:
      // 台本のエラーなど。API のメッセージをそのまま出す
      return { ...none, scriptError: error.detail ?? '3D モデルを作れませんでした（400）' };
    case 403:
      // 取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる
      return { ...none, refetchProject: true };
    case 503:
      return { ...none, sendError: SERVICE_UNAVAILABLE_MESSAGE };
    case 401:
      // 期限切れ（api/client.ts がログイン画面へ移す）
      return none;
    default:
      return { ...none, sendError: `3D モデルを作れませんでした（${error.status}）` };
  }
}

/** LLM 用の説明のコピーに失敗したときの文言（期限切れは null） */
export function toGuideCopyErrorMessage(error: unknown): string | null {
  if (error instanceof ClipboardError) return CLIPBOARD_FAILED_MESSAGE;
  if (error instanceof ApiError) {
    if (error.status === 401) return null;
    if (error.status === 503) return SERVICE_UNAVAILABLE_MESSAGE;
    return `LLM 用の説明を取れませんでした（${error.status}）`;
  }
  return 'LLM 用の説明を取れませんでした（サーバーに接続できませんでした）';
}

/**
 * 名前の変更・削除に失敗したときの文言（API のメッセージがあればそれを使う。期限切れは null）
 * @param action 「保存」「削除」（「〜できませんでした」の前の部分）
 */
export function toOperationErrorMessage(error: unknown, action: string): string | null {
  if (error instanceof ApiError) {
    if (error.status === 401) return null;
    return error.detail ?? `${action}できませんでした（${error.status}）`;
  }
  return `${action}できませんでした（サーバーに接続できませんでした）`;
}
