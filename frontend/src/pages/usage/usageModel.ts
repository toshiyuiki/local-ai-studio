import type { PeriodKind } from '../../services/period/period';
import type { UsageReport, UsageRow, UsageTotal } from '../../services/usage/types';

// 利用状況の画面の Model（15_screen_usage_audit.md の「2.」）。
// 管理者の画面（/admin/usage）と自分の画面（/account/usage）で共通に使う

/** 利用状況の期間の選択肢（既定は「今月」。「すべて」はない。操作ログは services/admin/auditLogFormat.ts） */
export const USAGE_PERIOD_KINDS: readonly Exclude<PeriodKind, 'all'>[] = [
  'thisMonth',
  'lastMonth',
  'custom',
];

/** トークン数を数え始めた日（feature/6-usage で messages にトークン数の列を足した日。15 の「2.」） */
export const TOKEN_COUNT_START_DATE = '2026-11-21';

/** 表の上の注記 */
export const TOKEN_COUNT_NOTE = `トークン数は ${TOKEN_COUNT_START_DATE} より前の分は数えていません`;

/** 行がないときの文言 */
export const USAGE_EMPTY_MESSAGE = 'この期間の利用はありません';

/** 合計の行の、プロジェクトの列に出す文言 */
export const USAGE_TOTAL_LABEL = '合計';

/** 利用状況の表の行（表示する文字列） */
export type UsageTableRow = {
  /** 行を区別する値（「プロジェクトの ID-ユーザーの ID」。合計の行は「total」） */
  key: string;
  /** プロジェクトの名前（合計の行は「合計」） */
  project: string;
  /** 「表示名（ログイン ID）」（管理者の画面だけ。合計の行は空） */
  user: string;
  /** チャットの送信数 */
  chat: string;
  /** RAG の送信数 */
  rag: string;
  /** 「入力 5,400 / 出力 2,100」の形 */
  tokens: string;
  /** 「4 回（6 枚）」の形 */
  images: string;
};

const NUMBER_FORMAT = new Intl.NumberFormat('ja-JP');

/** 数を3桁ごとに「,」で区切る */
export function formatCount(value: number): string {
  return NUMBER_FORMAT.format(value);
}

/** トークン数を「入力 5,400 / 出力 2,100」の形にする */
export function formatTokens(promptTokens: number, completionTokens: number): string {
  return `入力 ${formatCount(promptTokens)} / 出力 ${formatCount(completionTokens)}`;
}

/** 画像の生成を「4 回（6 枚）」の形にする */
export function formatImages(generations: number, images: number): string {
  return `${formatCount(generations)} 回（${formatCount(images)} 枚）`;
}

/** 数の列（行と合計で共通）を表示の文字列にする */
function formatCounts(
  counts: UsageTotal,
): Pick<UsageTableRow, 'chat' | 'rag' | 'tokens' | 'images'> {
  return {
    chat: formatCount(counts.chat_messages),
    rag: formatCount(counts.rag_messages),
    tokens: formatTokens(counts.prompt_tokens, counts.completion_tokens),
    images: formatImages(counts.image_generations, counts.images),
  };
}

/** 利用量の1行を表の行にする */
export function toUsageTableRow(row: UsageRow): UsageTableRow {
  return {
    key: `${row.project_id}-${row.user_id}`,
    project: row.project_name,
    user: `${row.display_name}（${row.login_id}）`,
    ...formatCounts(row),
  };
}

/** 合計を表の行にする */
export function toUsageTotalRow(total: UsageTotal): UsageTableRow {
  return { key: 'total', project: USAGE_TOTAL_LABEL, user: '', ...formatCounts(total) };
}

/**
 * 利用量の応答から、表の行と合計の行を作る。
 * 行がないときは合計の行を出さない（「この期間の利用はありません」だけを出す）
 */
export function toUsageTable(report: UsageReport): {
  rows: UsageTableRow[];
  total: UsageTableRow | null;
} {
  return {
    rows: report.rows.map(toUsageTableRow),
    total: report.rows.length === 0 ? null : toUsageTotalRow(report.total),
  };
}
