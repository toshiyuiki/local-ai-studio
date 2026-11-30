// 件数の表示の形（管理画面と画像検索の画面で共通に使う。refactor/7 で admin/format.ts から移した）

/** 数を「12,034」の形（3桁ごとにカンマ）にする */
export function formatCount(value: number): string {
  // ブラウザの言語の設定に左右されないよう、自分で区切る
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
