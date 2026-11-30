// 会話の履歴を日付で分ける（17_screen_layout.md の「4.」の「日付で分ける」）。
// 今日・昨日・今週（月曜日から）・今月・それより前は月ごと。日付はブラウザのタイムゾーンで決める。
// 今の日時は引数で受け取る（テストで日時を固定するため。Presenter が一覧を取得した時刻を渡す）

/** 日付で分けたまとまり */
export type DateGroup<T> = {
  /** 見出し（「今日」「昨日」「今週」「今月」「2026年10月」など） */
  label: string;
  /** まとまりに入る項目（渡した順のまま）と、名前の下に出す日時 */
  items: { item: T; time: string }[];
};

/** 2桁にそろえる */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** days 日前の 0 時（0 ならその日の 0 時） */
function daysBefore(day: Date, days: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - days);
}

/** その日の 0 時 */
function startOfDay(date: Date): Date {
  return daysBefore(date, 0);
}

/** 「14:02」 */
function timeOfDay(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 「11/26 17:15」 */
function monthDayTime(date: Date): string {
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${timeOfDay(date)}`;
}

/** 「2025/10/28」 */
function yearMonthDay(date: Date): string {
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/** 1 件の見出しと日時。上の行から順に当てはめ、最初に当てはまったまとまりに入れる */
function classify(updatedAt: Date, now: Date): { label: string; time: string } {
  const today = startOfDay(now);
  // 今日（時計のずれで未来の日時になったものも、今日に入れる）
  if (updatedAt >= today) return { label: '今日', time: timeOfDay(updatedAt) };
  if (updatedAt >= daysBefore(today, 1)) return { label: '昨日', time: monthDayTime(updatedAt) };
  // 今週の月曜日（getDay は日曜日が 0）
  const monday = daysBefore(today, (today.getDay() + 6) % 7);
  if (updatedAt >= monday) return { label: '今週', time: monthDayTime(updatedAt) };
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  if (updatedAt >= firstOfMonth) return { label: '今月', time: monthDayTime(updatedAt) };
  const label = `${updatedAt.getFullYear()}年${updatedAt.getMonth() + 1}月`;
  const time =
    updatedAt.getFullYear() === now.getFullYear()
      ? monthDayTime(updatedAt)
      : yearMonthDay(updatedAt);
  return { label, time };
}

/**
 * 項目を、更新日時（ISO 8601）で日付のまとまりに分ける。
 * 項目の並び（新しい順）は変えず、見出しは最初に出てきた順に並べる。会話のない見出しは出さない。
 * 同じ見出しの項目は、離れていても 1 つのまとまりにする（並びが新しい順から外れても見出しが重ならないように）。
 * 日時を読めない項目は、日時を空にして「日時が不明」に入れる
 */
export function groupByDate<T>(
  items: readonly T[],
  updatedAt: (item: T) => string,
  now: Date,
): DateGroup<T>[] {
  const groups = new Map<string, DateGroup<T>>();
  for (const item of items) {
    const date = new Date(updatedAt(item));
    const { label, time } = Number.isNaN(date.getTime())
      ? { label: '日時が不明', time: '' }
      : classify(date, now);
    const group = groups.get(label);
    if (group) {
      group.items.push({ item, time });
    } else {
      groups.set(label, { label, items: [{ item, time }] });
    }
  }
  return [...groups.values()];
}
