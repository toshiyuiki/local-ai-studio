// 画面のアドレスの値（/projects/:projectId など）を読む

/**
 * 画面のアドレスの ID を数値にする。
 * 正の整数でなければ null（存在しないものとして扱う）
 */
export function parseRouteId(value: string | undefined): number | null {
  if (value === undefined || !/^[1-9][0-9]*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}
