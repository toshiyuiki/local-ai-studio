import type { SelectOption } from '../../components/ui/SelectField';
import { countChars } from '../../services/text/charCount';
import type {
  ImageGeneration,
  ImageGenerationCreateRequest,
  ImageSampler,
} from '../../services/images/types';

// 画像生成の画面の入力欄の Model（14_screen_image.md の「3.」の「入力欄」）。
// 入力の確認、入力から API の本文への変換、「同じ設定で入力」、選択肢が変わったときの入力の整理

/** プロンプト・ネガティブプロンプトの最大の文字数 */
export const PROMPT_MAX_LENGTH = 1000;

/** LoRA の行の最大の数 */
export const LORA_MAX_ROWS = 3;

/** LoRA の強さの範囲 */
export const LORA_STRENGTH_MIN = -2;
export const LORA_STRENGTH_MAX = 2;

/** ステップの範囲 */
export const STEPS_MIN = 1;
export const STEPS_MAX = 30;

/** CFG の範囲 */
export const CFG_MIN = 1;
export const CFG_MAX = 10;

/** シードの最大 */
export const SEED_MAX = 4294967295;

/** 数値の入力欄の範囲 */
export type NumberRange = { min: number; max: number };

/** 数値の入力欄の範囲（入力欄の min・max に使う。確認は上の定数で行う） */
export type ImageFormRanges = {
  loraStrength: NumberRange;
  steps: NumberRange;
  cfg: NumberRange;
};

export const IMAGE_FORM_RANGES: ImageFormRanges = {
  loraStrength: { min: LORA_STRENGTH_MIN, max: LORA_STRENGTH_MAX },
  steps: { min: STEPS_MIN, max: STEPS_MAX },
  cfg: { min: CFG_MIN, max: CFG_MAX },
};

/** 入力欄の下に出す目安の文言 */
export const SETTINGS_HINT =
  'LCM-LoRA を使うときは、サンプラー lcm・ステップ 4・CFG 1.5 にします。使わないときは euler・ステップ 20・CFG 7 程度が目安です';

/** 使える画像生成モデルがないときの文言（入力欄の場所に出す） */
export const NO_IMAGE_MODEL_MESSAGE =
  'このプロジェクトで使える画像生成モデルがありません。管理者に設定を依頼してください';

/** 「同じ設定で入力」で、使えないモデル・LoRA を写さなかったときの文言 */
export const UNAVAILABLE_SETTINGS_NOTICE = '使えなくなったモデル・LoRA は入力していません';

/** サイズの選択肢（値は「幅x高さ」） */
export const SIZE_OPTIONS: readonly SelectOption[] = [
  { value: '512x512', label: '512×512' },
  { value: '512x768', label: '512×768（縦長）' },
  { value: '768x512', label: '768×512（横長）' },
];

/** サンプラーの選択肢 */
export const SAMPLER_OPTIONS: readonly SelectOption[] = [
  { value: 'lcm', label: 'lcm' },
  { value: 'euler', label: 'euler' },
];

/** 枚数の選択肢 */
export const BATCH_SIZE_OPTIONS: readonly SelectOption[] = ['1', '2', '3', '4'].map((value) => ({
  value,
  label: value,
}));

/** LoRA の1行 */
export type LoraRow = {
  /** 行を区別する値（追加した順の番号） */
  key: number;
  name: string;
  /** 強さ（入力欄の文字列） */
  strength: string;
};

/** 入力欄の状態（数値も入力欄の文字列のまま持つ） */
export type ImageForm = {
  prompt: string;
  negativePrompt: string;
  /** 選んだモデル（選んでいなければ null で、先頭を使う） */
  model: string | null;
  loras: LoraRow[];
  /** サイズ（SIZE_OPTIONS の値） */
  size: string;
  sampler: string;
  steps: string;
  cfg: string;
  /** シード（空なら毎回変わる） */
  seed: string;
  /** 枚数（BATCH_SIZE_OPTIONS の値） */
  batchSize: string;
};

/** 入力欄の1項目だけを変える操作で使う項目の名前（LoRA の行は別の操作で変える） */
export type ImageFormField = Exclude<keyof ImageForm, 'loras'>;

/** 入力欄の最初の値 */
export const INITIAL_FORM: ImageForm = {
  prompt: '',
  negativePrompt: '',
  model: null,
  loras: [],
  size: '512x512',
  sampler: 'lcm',
  steps: '4',
  cfg: '1.5',
  seed: '',
  batchSize: '1',
};

/** 追加した LoRA の行の、強さの最初の値 */
export const INITIAL_LORA_STRENGTH = '1.0';

/** 確認に通らないときの理由（項目ごと。問題がなければ null） */
export type ImageFormErrors = {
  prompt: string | null;
  negativePrompt: string | null;
  /** LoRA の行ごと（key で引く） */
  loras: Record<number, { name: string | null; strength: string | null }>;
  steps: string | null;
  cfg: string | null;
  seed: string | null;
};

/** 入力の確認の結果 */
export type ImageFormCheck = {
  errors: ImageFormErrors;
  /** 確認に通ったときの本文（通らなければ null） */
  request: ImageGenerationCreateRequest | null;
};

/** 使うモデル（選んだモデルが今も使えればそれ、なければ先頭。使えるモデルがなければ null） */
export function resolveModel(models: readonly string[], choice: string | null): string | null {
  if (choice !== null && models.includes(choice)) return choice;
  return models[0] ?? null;
}

/** 次に追加する LoRA の行の名前（まだ選んでいない LoRA の先頭。なければ null） */
export function nextLoraName(loras: readonly string[], rows: readonly LoraRow[]): string | null {
  return loras.find((name) => !rows.some((row) => row.name === name)) ?? null;
}

/**
 * LoRA の行の選択肢（ほかの行で選んでいる LoRA を外す。同じ LoRA を2回選べないようにする）。
 * 自分の行で選んでいる LoRA は残す
 */
export function loraOptionsForRow(
  loras: readonly string[],
  rows: readonly LoraRow[],
  key: number,
): string[] {
  return loras.filter((name) => !rows.some((row) => row.key !== key && row.name === name));
}

/** 「LoRA を追加」を押せるか（3 行まで。まだ選んでいない LoRA があるとき） */
export function canAddLora(loras: readonly string[], rows: readonly LoraRow[]): boolean {
  return rows.length < LORA_MAX_ROWS && nextLoraName(loras, rows) !== null;
}

/**
 * プロジェクトの情報を取り直して選択肢が変わったときに、入力を整理する。
 * 選択肢から消えた LoRA の行を外し、消えたモデルの選択をやめる（先頭に戻る）
 */
export function pruneForm(
  form: ImageForm,
  models: readonly string[],
  loras: readonly string[],
): ImageForm {
  const keptLoras = form.loras.filter((row) => loras.includes(row.name));
  const model = form.model !== null && models.includes(form.model) ? form.model : null;
  if (keptLoras.length === form.loras.length && model === form.model) return form;
  return { ...form, model, loras: keptLoras };
}

/** 数値の文字列（整数・小数。符号つき）を数にする。数でなければ null */
function parseDecimal(value: string): number | null {
  const trimmed = value.trim();
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** 0 以上の整数の文字列を数にする。整数でなければ null */
function parseInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** サイズの値（「512x768」）を幅と高さにする。選択肢にない値なら 512×512 */
function parseSize(size: string): { width: number; height: number } {
  const option = SIZE_OPTIONS.find((o) => o.value === size) ?? SIZE_OPTIONS[0];
  const [width, height] = option.value.split('x').map(Number);
  return { width, height };
}

/** サンプラーの値。選択肢にない値なら lcm */
function toSampler(value: string): ImageSampler {
  return value === 'euler' ? 'euler' : 'lcm';
}

/**
 * 入力を確かめ、通れば API の本文を作る（23_api_image.md の「6.」の「作成」の決まり）。
 * 画面での確認は表示のためだけで、最後はサーバーが確かめる
 * @param model 使うモデル（resolveModel の結果）
 */
export function checkImageForm(form: ImageForm, model: string): ImageFormCheck {
  const promptLength = countChars(form.prompt);
  const prompt =
    form.prompt.trim() === ''
      ? 'プロンプトを入力してください'
      : promptLength > PROMPT_MAX_LENGTH
        ? `プロンプトは ${PROMPT_MAX_LENGTH} 文字以内で入力してください`
        : null;
  const negativePrompt =
    countChars(form.negativePrompt) > PROMPT_MAX_LENGTH
      ? `ネガティブプロンプトは ${PROMPT_MAX_LENGTH} 文字以内で入力してください`
      : null;

  const loraErrors: ImageFormErrors['loras'] = {};
  const loras: { name: string; strength: number }[] = [];
  form.loras.forEach((row, index) => {
    const duplicated = form.loras.slice(0, index).some((other) => other.name === row.name);
    const strength = parseDecimal(row.strength);
    const strengthOk =
      strength !== null && strength >= LORA_STRENGTH_MIN && strength <= LORA_STRENGTH_MAX;
    loraErrors[row.key] = {
      name: duplicated ? '同じ LoRA を2回選ぶことはできません' : null,
      strength: strengthOk
        ? null
        : `強さは ${formatDecimal(LORA_STRENGTH_MIN)}〜${formatDecimal(LORA_STRENGTH_MAX)} の数値で入力してください`,
    };
    if (strength !== null) loras.push({ name: row.name, strength });
  });

  const steps = parseInteger(form.steps);
  const stepsError =
    steps !== null && steps >= STEPS_MIN && steps <= STEPS_MAX
      ? null
      : `ステップは ${STEPS_MIN}〜${STEPS_MAX} の整数で入力してください`;

  const cfg = parseDecimal(form.cfg);
  const cfgError =
    cfg !== null && cfg >= CFG_MIN && cfg <= CFG_MAX
      ? null
      : `CFG は ${formatDecimal(CFG_MIN)}〜${formatDecimal(CFG_MAX)} の数値で入力してください`;

  const seedEmpty = form.seed.trim() === '';
  const seed = seedEmpty ? null : parseInteger(form.seed);
  const seedError =
    seedEmpty || (seed !== null && seed <= SEED_MAX)
      ? null
      : `シードは 0〜${SEED_MAX} の整数で入力してください（空なら毎回変わります）`;

  const errors: ImageFormErrors = {
    prompt,
    negativePrompt,
    loras: loraErrors,
    steps: stepsError,
    cfg: cfgError,
    seed: seedError,
  };
  const hasError =
    prompt !== null ||
    negativePrompt !== null ||
    Object.values(loraErrors).some((e) => e.name !== null || e.strength !== null) ||
    stepsError !== null ||
    cfgError !== null ||
    seedError !== null;
  if (hasError || steps === null || cfg === null) return { errors, request: null };

  const { width, height } = parseSize(form.size);
  return {
    errors,
    request: {
      prompt: form.prompt,
      negative_prompt: form.negativePrompt,
      model,
      loras,
      width,
      height,
      sampler: toSampler(form.sampler),
      steps,
      cfg,
      seed,
      batch_size: Number(form.batchSize) || 1,
    },
  };
}

/** 空の確認の理由（「生成する」を押す前など、理由を表示しないときに使う） */
export const NO_ERRORS: ImageFormErrors = {
  prompt: null,
  negativePrompt: null,
  loras: {},
  steps: null,
  cfg: null,
  seed: null,
};

/** 数を入力欄の文字列にする（整数でも「1.0」のように小数第1位まで出す） */
export function formatDecimal(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

/** 「同じ設定で入力」の結果 */
export type CopiedForm = {
  form: ImageForm;
  /** 使えないモデル・LoRA を写さなかったか */
  skipped: boolean;
};

/**
 * 生成の設定を入力欄に写す（「同じ設定で入力」）。シードも写す。
 * 今のプロジェクトで使えないモデル・LoRA は写さない（モデルは今の選択のまま）
 * @param nextKey LoRA の行の key を作る関数（呼ぶたびに新しい番号を返す）
 */
export function copyGenerationToForm(
  generation: ImageGeneration,
  current: ImageForm,
  models: readonly string[],
  loras: readonly string[],
  nextKey: () => number,
): CopiedForm {
  const modelAvailable = models.includes(generation.model);
  const usableLoras = generation.loras
    .filter((lora) => loras.includes(lora.name))
    .slice(0, LORA_MAX_ROWS);
  const size = `${generation.width}x${generation.height}`;
  return {
    form: {
      prompt: generation.prompt,
      negativePrompt: generation.negative_prompt,
      model: modelAvailable ? generation.model : current.model,
      loras: usableLoras.map((lora) => ({
        key: nextKey(),
        name: lora.name,
        strength: formatDecimal(lora.strength),
      })),
      size: SIZE_OPTIONS.some((o) => o.value === size) ? size : INITIAL_FORM.size,
      sampler: generation.sampler,
      steps: String(generation.steps),
      cfg: formatDecimal(generation.cfg),
      seed: String(generation.seed),
      batchSize: String(generation.batch_size),
    },
    skipped: !modelAvailable || usableLoras.length < generation.loras.length,
  };
}
