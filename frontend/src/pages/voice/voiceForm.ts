import {
  isLoadingQuery,
  toLoadErrorMessage,
  type QueryState,
} from '../../services/errors/loadErrors';
import { countChars } from '../../services/text/charCount';
import { formatTenths, parseTenths } from '../../services/text/tenths';
import type {
  VoiceGeneration,
  VoiceGenerationCreateRequest,
  VoiceInfo,
} from '../../services/voice/types';

// ボイスの画面の入力欄の Model（1A_screen_voice.md の「3.」の「入力欄」）。
// 入力の確認、文字数の表示、声を変えたときのスタイルの選び直し、声・スタイルの選択欄の状態、
// 入力から API の本文への変換、「同じ設定で入力」

/** 文章の最大の文字数 */
export const VOICE_TEXT_MAX_LENGTH = 300;

/** 声を選んだときに、まず選ぶスタイル（なければ最初のスタイル） */
export const DEFAULT_STYLE = 'Neutral';

/** 小数第 1 位までの数の範囲（入力欄の min・max と、確認に使う） */
export type TenthsRange = { min: number; max: number };

/** 速さ・スタイルの強さ・声の高さの範囲（28_api_voice.md の「5.」の「作成」） */
export const SPEED_RANGE: TenthsRange = { min: 0.5, max: 2.0 };
export const STYLE_WEIGHT_RANGE: TenthsRange = { min: 0.0, max: 10.0 };
export const PITCH_RANGE: TenthsRange = { min: 0.7, max: 1.3 };

/** 数値の入力欄の刻み */
export const TENTHS_STEP = 0.1;

/** 数値の 3 つの項目の下に出す説明 */
export const NUMBER_NOTES = {
  speed: '大きいほど速く読みます',
  styleWeight: '大きいほどスタイルが強く出ます。大きすぎると声が崩れることがあります',
  pitch: '1.0 以外にすると、生成が数秒長くなります',
} as const;

/** 文章の入力欄の説明（改行の扱い） */
export const TEXT_NOTE = '改行すると、行ごとに読み、間に短い無音が入ります';

/** 入力欄の下に出す目安の文言 */
export const SETTINGS_HINT =
  '目安：短い文で約 10 秒、長い文は読み上げの長さとほぼ同じ時間（速さ 1.0）。最初の 1 本は、モデルの読み込みで約 1 分長くなります（ほかの生成を待つ時間は含みません）';

/** 入力欄の状態（数値も入力欄の文字列のまま持つ。声・スタイルは、声の一覧を読むまで空） */
export type VoiceForm = {
  text: string;
  voice: string;
  style: string;
  speed: string;
  styleWeight: string;
  pitch: string;
};

/** 入力欄の項目の名前 */
export type VoiceFormField = keyof VoiceForm;

/** 入力欄の最初の値 */
export const INITIAL_FORM: VoiceForm = {
  text: '',
  voice: '',
  style: '',
  speed: '1.0',
  styleWeight: '1.0',
  pitch: '1.0',
};

/** 確認に通らないときの理由（項目ごと。問題がなければ null） */
export type VoiceFormErrors = Record<VoiceFormField, string | null>;

/** 空の確認の理由（「生成する」を押す前など、理由を表示しないときに使う） */
export const NO_ERRORS: VoiceFormErrors = {
  text: null,
  voice: null,
  style: null,
  speed: null,
  styleWeight: null,
  pitch: null,
};

/** 入力の確認の結果 */
export type VoiceFormCheck = {
  errors: VoiceFormErrors;
  /** 確認に通ったときの本文（通らなければ null） */
  request: VoiceGenerationCreateRequest | null;
};

/** 文章の文字数の表示（「12 / 300」） */
export function formatTextLength(text: string): string {
  return `${countChars(text)} / ${VOICE_TEXT_MAX_LENGTH}`;
}

/** 声を選んだときに、まず選ぶスタイル（Neutral。なければ最初のスタイル。スタイルがなければ空） */
export function defaultStyle(styles: readonly string[]): string {
  return styles.includes(DEFAULT_STYLE) ? DEFAULT_STYLE : (styles[0] ?? '');
}

/**
 * 声を変えたときの入力欄。スタイルは、今のスタイルが新しい声にもあればそのまま残し、
 * なければ Neutral（なければ最初のスタイル）にする。声が一覧にないときは、スタイルをそのまま残す
 */
export function changeVoice(
  form: VoiceForm,
  voice: string,
  voices: readonly VoiceInfo[],
): VoiceForm {
  const styles = voices.find((info) => info.name === voice)?.styles;
  if (!styles) return { ...form, voice };
  return { ...form, voice, style: styles.includes(form.style) ? form.style : defaultStyle(styles) };
}

/**
 * 声の一覧を読んだあとの入力欄。まだ声を選んでいなければ、一覧の最初の声と、そのスタイルを選ぶ。
 * 選んでいれば（「同じ設定で入力」で一覧にない声を写したときも）そのまま
 */
export function withDefaultVoice(form: VoiceForm, voices: readonly VoiceInfo[]): VoiceForm {
  const first = voices[0];
  if (form.voice !== '' || !first) return form;
  return { ...form, voice: first.name, style: defaultStyle(first.styles) };
}

/** 選択欄の選択肢（今の値が一覧にないときは、それも先頭に足す。選択欄が今の値を正しく出すため） */
export function selectOptions(names: readonly string[], current: string): string[] {
  return current === '' || names.includes(current) ? [...names] : [current, ...names];
}

/** 選んでいる声のスタイル（声が一覧になければ空） */
export function stylesOf(voices: readonly VoiceInfo[], voice: string): string[] {
  return voices.find((info) => info.name === voice)?.styles ?? [];
}

/** 声が 1 つもないときの文言 */
export const NO_VOICES_MESSAGE =
  '声のモデルがありません。管理者に、声のモデルを置くよう伝えてください';

/** 声・スタイルの選択欄の状態（声の一覧の読み込みの結果） */
export type VoiceSelectState =
  | { kind: 'loading' }
  | { kind: 'empty'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; voiceOptions: readonly string[]; styleOptions: readonly string[] };

/**
 * 声の一覧の読み込みの状態から、声・スタイルの選択欄の状態を決める。
 * 読み込み中（再読み込みの間も）・エラー・声がない・選べる、のどれか。
 * 選べるときは、今の声・スタイルが一覧になくても選択肢に足す（selectOptions）
 */
export function toVoiceSelectState(
  query: QueryState,
  voices: readonly VoiceInfo[],
  form: Pick<VoiceForm, 'voice' | 'style'>,
): VoiceSelectState {
  if (isLoadingQuery(query)) return { kind: 'loading' };
  if (query.isError) {
    return { kind: 'error', message: toLoadErrorMessage(query.error, '声の一覧') };
  }
  if (voices.length === 0) return { kind: 'empty', message: NO_VOICES_MESSAGE };
  return {
    kind: 'ready',
    voiceOptions: selectOptions(
      voices.map((info) => info.name),
      form.voice,
    ),
    styleOptions: selectOptions(stylesOf(voices, form.voice), form.style),
  };
}

/** 小数第 1 位までの数を確かめる。通らなければ理由を返す */
function checkTenths(
  value: string,
  range: TenthsRange,
  label: string,
): { value: number | null; error: string | null } {
  const parsed = parseTenths(value);
  if (parsed !== null && parsed >= range.min && parsed <= range.max) {
    return { value: parsed, error: null };
  }
  return {
    value: null,
    error: `${label}は ${formatTenths(range.min)}〜${formatTenths(range.max)} の数で入力してください（小数第 1 位まで）`,
  };
}

/**
 * 入力を確かめ、通れば API の本文を作る（28_api_voice.md の「5.」の「作成」の決まり）。
 * 画面での確認は表示のためだけで、最後はサーバーが確かめる（声・スタイルがあるかも、サーバーが確かめる）
 */
export function checkVoiceForm(form: VoiceForm): VoiceFormCheck {
  const text =
    form.text.trim() === ''
      ? '文章を入力してください'
      : countChars(form.text) > VOICE_TEXT_MAX_LENGTH
        ? `文章は ${VOICE_TEXT_MAX_LENGTH} 文字以内で入力してください`
        : null;
  const voice = form.voice === '' ? '声を選んでください' : null;
  const style = form.style === '' ? 'スタイルを選んでください' : null;
  const speed = checkTenths(form.speed, SPEED_RANGE, '速さ');
  const styleWeight = checkTenths(form.styleWeight, STYLE_WEIGHT_RANGE, 'スタイルの強さ');
  const pitch = checkTenths(form.pitch, PITCH_RANGE, '声の高さ');

  const errors: VoiceFormErrors = {
    text,
    voice,
    style,
    speed: speed.error,
    styleWeight: styleWeight.error,
    pitch: pitch.error,
  };
  if (
    Object.values(errors).some((error) => error !== null) ||
    speed.value === null ||
    styleWeight.value === null ||
    pitch.value === null
  ) {
    return { errors, request: null };
  }
  return {
    errors,
    request: {
      text: form.text,
      voice: form.voice,
      style: form.style,
      speed: speed.value,
      style_weight: styleWeight.value,
      pitch: pitch.value,
    },
  };
}

/** 生成の設定を入力欄に写す（「同じ設定で入力」）。声が今の一覧になくても、そのまま写す */
export function copyGenerationToForm(generation: VoiceGeneration): VoiceForm {
  return {
    text: generation.text,
    voice: generation.voice,
    style: generation.style,
    speed: formatTenths(generation.speed),
    styleWeight: formatTenths(generation.style_weight),
    pitch: formatTenths(generation.pitch),
  };
}
