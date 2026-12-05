import { countChars } from '../../services/text/charCount';
import type { SoundGeneration, SoundGenerationCreateRequest } from '../../services/sound/types';

// 効果音の画面の入力欄の Model（19_screen_sound.md の「3.」の「入力欄」）。
// 入力の確認、日本語の文字の判定、入力から API の本文への変換、「同じ設定で入力」

/** 作りたい音・除きたい音の最大の文字数 */
export const SOUND_PROMPT_MAX_LENGTH = 500;

/** 長さ（秒）の範囲（0.1 秒刻み） */
export const SECONDS_MIN = 0.1;
export const SECONDS_MAX = 10;

/** 長さの入力欄の刻み */
export const SECONDS_STEP = 0.1;

/** ステップの範囲 */
export const STEPS_MIN = 10;
export const STEPS_MAX = 50;

/** シードの最大 */
export const SEED_MAX = 4294967295;

/** 数値の入力欄の範囲（step は入力欄の刻み） */
export type NumberRange = { min: number; max: number; step: number };

/** 長さ・ステップの入力欄の範囲（入力欄の min・max・step に使う。確認は上の定数で行う） */
export const SECONDS_RANGE: NumberRange = {
  min: SECONDS_MIN,
  max: SECONDS_MAX,
  step: SECONDS_STEP,
};
export const STEPS_RANGE: NumberRange = { min: STEPS_MIN, max: STEPS_MAX, step: 1 };

/** 「作りたい音」の例（試しで説明に近い音になったもの。押すと入力欄に写す） */
export const SOUND_PROMPT_EXAMPLES: readonly string[] = [
  'three knocks on a wooden door',
  'glass bottle shattering on a concrete floor',
  'footsteps walking on gravel',
  'distant explosion with rumble',
  'short UI button click sound, clean, digital',
  'heavy rain falling on a tin roof',
];

/** 日本語の文字があるときに、その欄の下に出す注意（送るのは止めない） */
export const JAPANESE_WARNING = '日本語はほとんど読めません。英語で書いてください';

/** 入力欄の下に出す目安の文言 */
export const SETTINGS_HINT =
  '目安：1 秒以下で約 70 秒、3 秒で約 80 秒、10 秒で約 2 分半（ステップ 25。ほかの生成を待つ時間は含みません）';

/** 入力欄の状態（数値も入力欄の文字列のまま持つ） */
export type SoundForm = {
  prompt: string;
  negativePrompt: string;
  /** 長さ（秒。0.1 秒刻み） */
  seconds: string;
  steps: string;
  /** シード（空なら毎回変わる） */
  seed: string;
};

/** 入力欄の項目の名前 */
export type SoundFormField = keyof SoundForm;

/** 入力欄の最初の値 */
export const INITIAL_FORM: SoundForm = {
  prompt: '',
  negativePrompt: '',
  seconds: '0.5',
  steps: '25',
  seed: '',
};

/** 確認に通らないときの理由（項目ごと。問題がなければ null） */
export type SoundFormErrors = {
  prompt: string | null;
  negativePrompt: string | null;
  seconds: string | null;
  steps: string | null;
  seed: string | null;
};

/** 空の確認の理由（「生成する」を押す前など、理由を表示しないときに使う） */
export const NO_ERRORS: SoundFormErrors = {
  prompt: null,
  negativePrompt: null,
  seconds: null,
  steps: null,
  seed: null,
};

/** 入力の確認の結果 */
export type SoundFormCheck = {
  errors: SoundFormErrors;
  /** 確認に通ったときの本文（通らなければ null） */
  request: SoundGenerationCreateRequest | null;
};

// ひらがな・カタカナ（半角を含む）・漢字
const JAPANESE_PATTERN = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** 日本語の文字（ひらがな・カタカナ・漢字）があるか */
export function containsJapanese(value: string): boolean {
  return JAPANESE_PATTERN.test(value);
}

/** 0 以上の整数の文字列を数にする。整数でなければ null */
function parseInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * 長さの文字列を数にする。0.1 の倍数（小数第 1 位まで）でなければ null。
 * 0.3 は 2 進数では 0.1 の 3 倍ちょうどにならないため、10 倍して整数に近いかで確かめる
 */
function parseTenths(value: string): number | null {
  const trimmed = value.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) return null;
  const tenths = Math.round(Number(trimmed) * 10);
  if (Math.abs(Number(trimmed) * 10 - tenths) > 1e-6) return null;
  return tenths / 10;
}

/** 長さを小数第 1 位まで出す（0.5 → 「0.5」、3 → 「3.0」） */
export function formatSeconds(seconds: number): string {
  return seconds.toFixed(1);
}

/**
 * 入力を確かめ、通れば API の本文を作る（27_api_sound.md の「5.」の「作成」の決まり）。
 * 画面での確認は表示のためだけで、最後はサーバーが確かめる。日本語の文字は注意だけで、確認には含めない
 */
export function checkSoundForm(form: SoundForm): SoundFormCheck {
  const prompt =
    form.prompt.trim() === ''
      ? '作りたい音を入力してください'
      : countChars(form.prompt) > SOUND_PROMPT_MAX_LENGTH
        ? `作りたい音は ${SOUND_PROMPT_MAX_LENGTH} 文字以内で入力してください`
        : null;
  const negativePrompt =
    countChars(form.negativePrompt) > SOUND_PROMPT_MAX_LENGTH
      ? `除きたい音は ${SOUND_PROMPT_MAX_LENGTH} 文字以内で入力してください`
      : null;

  const seconds = parseTenths(form.seconds);
  const secondsError =
    seconds !== null && seconds >= SECONDS_MIN && seconds <= SECONDS_MAX
      ? null
      : `長さは ${formatSeconds(SECONDS_MIN)}〜${formatSeconds(SECONDS_MAX)} の数で入力してください（0.1 秒刻み）`;

  const steps = parseInteger(form.steps);
  const stepsError =
    steps !== null && steps >= STEPS_MIN && steps <= STEPS_MAX
      ? null
      : `ステップは ${STEPS_MIN}〜${STEPS_MAX} の整数で入力してください`;

  const seedEmpty = form.seed.trim() === '';
  const seed = seedEmpty ? null : parseInteger(form.seed);
  const seedError =
    seedEmpty || (seed !== null && seed <= SEED_MAX)
      ? null
      : `シードは 0〜${SEED_MAX} の整数で入力してください（空なら毎回変わります）`;

  const errors: SoundFormErrors = {
    prompt,
    negativePrompt,
    seconds: secondsError,
    steps: stepsError,
    seed: seedError,
  };
  if (Object.values(errors).some((error) => error !== null) || steps === null || seconds === null) {
    return { errors, request: null };
  }
  return {
    errors,
    request: {
      prompt: form.prompt,
      negative_prompt: form.negativePrompt,
      seconds,
      steps,
      seed,
    },
  };
}

/** 生成の設定を入力欄に写す（「同じ設定で入力」）。シードも写す */
export function copyGenerationToForm(generation: SoundGeneration): SoundForm {
  return {
    prompt: generation.prompt,
    negativePrompt: generation.negative_prompt,
    seconds: formatSeconds(generation.seconds),
    steps: String(generation.steps),
    seed: String(generation.seed),
  };
}
