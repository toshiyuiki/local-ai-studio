import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../auth/passwordRules';
import { countChars } from '../text/charCount';

// 管理画面の入力の確認（20_api_auth_user_project.md の「4.」「5.」の規則）。
// 問題があればメッセージを、なければ null を返す。サーバーも同じ規則で確かめる

const LOGIN_ID_PATTERN = /^[a-z0-9._-]{3,32}$/;

/** 文字数が範囲に入っているか */
function lengthBetween(value: string, min: number, max: number): boolean {
  const length = countChars(value);
  return length >= min && length <= max;
}

/** ログイン ID：英小文字・数字・「.」「_」「-」で3〜32文字 */
export function validateLoginId(value: string): string | null {
  if (value === '') return 'ログイン ID を入力してください';
  if (!LOGIN_ID_PATTERN.test(value)) {
    return 'ログイン ID は英小文字・数字・「.」「_」「-」で3〜32文字にしてください';
  }
  return null;
}

/** 表示名：1〜50文字 */
export function validateDisplayName(value: string): string | null {
  if (value === '') return '表示名を入力してください';
  if (!lengthBetween(value, 1, 50)) return '表示名は50文字以内にしてください';
  return null;
}

/** パスワード：8〜128文字 */
export function validatePassword(value: string): string | null {
  if (value === '') return 'パスワードを入力してください';
  if (!lengthBetween(value, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)) {
    return `パスワードは${PASSWORD_MIN_LENGTH}〜${PASSWORD_MAX_LENGTH}文字にしてください`;
  }
  return null;
}

/** プロジェクトの名称：1〜100文字 */
export function validateProjectName(value: string): string | null {
  if (value === '') return '名称を入力してください';
  if (!lengthBetween(value, 1, 100)) return '名称は100文字以内にしてください';
  return null;
}

/** プロジェクトの説明：0〜1000文字 */
export function validateDescription(value: string): string | null {
  if (!lengthBetween(value, 0, 1000)) return '説明は1000文字以内にしてください';
  return null;
}

/** 項目ごとのエラー（エラーのない項目は持たない） */
export type FieldErrors<K extends string> = Partial<Record<K, string>>;

/** 項目ごとの確認の結果から、エラーのある項目だけを集める */
export function collectErrors<K extends string>(results: Record<K, string | null>): FieldErrors<K> {
  const errors: FieldErrors<K> = {};
  for (const key of Object.keys(results) as K[]) {
    const message = results[key];
    if (message !== null) errors[key] = message;
  }
  return errors;
}

/** エラーがあるか */
export function hasErrors(errors: FieldErrors<string>): boolean {
  return Object.keys(errors).length > 0;
}

/** ナレッジの名称：1〜100文字（プロジェクトの名称と同じ規則・文言） */
export function validateKnowledgeBaseName(value: string): string | null {
  return validateProjectName(value);
}

/** 画像ライブラリの名称：1〜100文字（ナレッジと同じ規則・文言） */
export function validateImageLibraryName(value: string): string | null {
  return validateProjectName(value);
}
