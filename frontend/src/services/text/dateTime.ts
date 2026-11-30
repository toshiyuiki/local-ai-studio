// 日時の表示の形（管理画面と画像生成の画面で共通に使う）

/** 2桁にそろえる */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 日時（ISO 8601）を「2026-11-13 10:00」の形（ブラウザのタイムゾーン）にする。読めなければそのまま返す */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** 日時（ISO 8601）を「2026-11-21 10:00:05」の形（秒まで。ブラウザのタイムゾーン）にする。読めなければそのまま返す */
export function formatDateTimeWithSeconds(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${formatDateTime(value)}:${pad(date.getSeconds())}`;
}
