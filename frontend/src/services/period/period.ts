// 期間の計算（15_screen_usage_audit.md の「2.」の「期間」、「3.」の絞り込み）。
// 利用状況と操作ログの画面で共通に使う。日付の区切りはブラウザのタイムゾーン

/** 期間の選び方（all：すべて。操作ログだけで使う） */
export type PeriodKind = 'all' | 'thisMonth' | 'lastMonth' | 'custom';

/** 期間の入力 */
export type PeriodInput = {
  kind: PeriodKind;
  /** 「期間を指定」の始まりの日（「2026-11-01」の形。input type="date" の値） */
  startDate: string;
  /** 「期間を指定」の終わりの日（この日を含む） */
  endDate: string;
};

/** API に送る期間（ISO 8601。from を含み、to を含まない） */
export type PeriodRange = {
  from: string;
  to: string;
};

/** 期間の入力のエラー（入力欄ごと） */
export type PeriodErrors = {
  startDate?: string;
  endDate?: string;
};

/** 期間の計算の結果（「すべて」のときは range が null） */
export type PeriodResult =
  { ok: true; range: PeriodRange | null } | { ok: false; errors: PeriodErrors };

/** 期間の長さの上限（日。24_api_usage_audit.md の「2.」） */
export const MAX_PERIOD_DAYS = 400;

/** 期間の選び方の表示 */
export const PERIOD_KIND_LABELS: Record<PeriodKind, string> = {
  all: 'すべて',
  thisMonth: '今月',
  lastMonth: '先月',
  custom: '期間を指定',
};

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 2桁にそろえる */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 日付（ブラウザのタイムゾーン）を「2026-11-01」の形にする（input type="date" の値） */
export function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 「2026-11-01」の形の日付を、年・月（0 始まり）・日に分ける。正しい日付でなければ null */
function parseDate(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  // 2月30日などの、ない日付を除く（Date は繰り上げてしまうため、戻した値で比べる）
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/** ブラウザのタイムゾーンの、その日の 0 時から期間を作る */
function toRange(from: Date, to: Date): PeriodRange {
  return { from: from.toISOString(), to: to.toISOString() };
}

/** 今月（今月の初めの 0 時から、来月の初めの 0 時まで） */
export function thisMonthRange(now: Date): PeriodRange {
  return toRange(
    new Date(now.getFullYear(), now.getMonth(), 1),
    new Date(now.getFullYear(), now.getMonth() + 1, 1),
  );
}

/** 先月（先月の初めの 0 時から、今月の初めの 0 時まで。1月なら前の年の12月） */
export function lastMonthRange(now: Date): PeriodRange {
  return toRange(
    new Date(now.getFullYear(), now.getMonth() - 1, 1),
    new Date(now.getFullYear(), now.getMonth(), 1),
  );
}

/**
 * 「期間を指定」の入力から期間を作る（終わりの日を含むため、to は終わりの日の翌日の 0 時）。
 * 日付がない・正しくない、始まりが終わりよりあと、400 日より長いときはエラー
 */
export function customRange(startDate: string, endDate: string): PeriodResult {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  const errors: PeriodErrors = {};
  if (!start) errors.startDate = '始まりの日付を入れてください';
  if (!end) errors.endDate = '終わりの日付を入れてください';
  if (!start || !end) return { ok: false, errors };

  // 日数は、タイムゾーン（夏時間）に左右されないよう、暦の日付で数える（始まりと終わりの日を含む）
  const days =
    (Date.UTC(end.year, end.month, end.day) - Date.UTC(start.year, start.month, start.day)) /
      DAY_MS +
    1;
  if (days < 1) {
    return {
      ok: false,
      errors: { endDate: '終わりの日付は、始まりの日付と同じかあとにしてください' },
    };
  }
  if (days > MAX_PERIOD_DAYS) {
    return { ok: false, errors: { endDate: `期間は ${MAX_PERIOD_DAYS} 日以内にしてください` } };
  }
  return {
    ok: true,
    range: toRange(
      new Date(start.year, start.month, start.day),
      new Date(end.year, end.month, end.day + 1),
    ),
  };
}

/**
 * 期間の入力から、API に送る期間を作る
 * @param now 今の日時（今月・先月の計算に使う）
 */
export function toPeriodRange(input: PeriodInput, now: Date): PeriodResult {
  switch (input.kind) {
    case 'all':
      return { ok: true, range: null };
    case 'thisMonth':
      return { ok: true, range: thisMonthRange(now) };
    case 'lastMonth':
      return { ok: true, range: lastMonthRange(now) };
    case 'custom':
      return customRange(input.startDate, input.endDate);
  }
}

/** 「期間を指定」を選んだときの、最初の日付（今月の初めの日から今日まで） */
export function defaultCustomDates(now: Date): { startDate: string; endDate: string } {
  return {
    startDate: toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)),
    endDate: toDateInputValue(now),
  };
}
