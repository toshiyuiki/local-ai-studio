import type { StatusTone } from '../text/statusTone';
import type { KnowledgeDocumentStatus, LibraryImageStatus } from './types';

// ナレッジの文書・画像ライブラリの画像で共通の、処理の状態の判定・表示・取り直しの間隔
// （13_screen_rag.md の「2.」の「文書の表」、16_screen_image_search.md の「3.」の「画像の一覧」。
// 06_frontend_architecture.md の「10.」）。どちらも裏の作業者が処理し、状態の値が同じ

/** 処理の状態（待機中・処理中・完了・エラー） */
export type ProcessingStatus = 'pending' | 'processing' | 'ready' | 'error';

/** A と B が同じ型か（違えば、下の型の検査で失敗する） */
type AssertSame<A, B extends A> = [A, B];

/** 文書・画像の状態の型が、ProcessingStatus と同じであることを確かめる（API の型が変わったら気づくため） */
export type ProcessingStatusTypeChecks = [
  AssertSame<ProcessingStatus, KnowledgeDocumentStatus>,
  AssertSame<KnowledgeDocumentStatus, ProcessingStatus>,
  AssertSame<ProcessingStatus, LibraryImageStatus>,
  AssertSame<LibraryImageStatus, ProcessingStatus>,
];

/** 待機中・処理中のものがある間、一覧を取り直す間隔（ミリ秒） */
export const PROCESSING_POLL_INTERVAL_MS = 3000;

/** 待機中・処理中か */
function isInProgress(status: ProcessingStatus): boolean {
  return status === 'pending' || status === 'processing';
}

/** 待機中・処理中のものが1つでもあるか（あれば、一覧を取り直し続ける） */
export function hasInProgressItems(
  items: readonly { status: ProcessingStatus }[] | undefined,
): boolean {
  return (items ?? []).some((item) => isInProgress(item.status));
}

/**
 * 一覧を取り直す間隔（TanStack Query の refetchInterval に渡す値）。
 * 待機中・処理中のものがある間だけ 3 秒ごとに取り直す（作業者の進み具合を表示するため）。
 * 読み込みのエラーの間も、前に読み込めた一覧に待機中・処理中があれば取り直し続ける
 * @param data 一覧の問い合わせのデータ（query.state.data）
 */
export function processingRefetchInterval(
  data: readonly { status: ProcessingStatus }[] | undefined,
): number | false {
  return hasInProgressItems(data) ? PROCESSING_POLL_INTERVAL_MS : false;
}

const PROCESSING_STATUS_LABELS: Record<ProcessingStatus, string> = {
  pending: '待機中',
  processing: '処理中',
  ready: '完了',
  error: 'エラー',
};

/** 状態の表示（「待機中」「処理中」「完了」「エラー」） */
export function processingStatusLabel(status: ProcessingStatus): string {
  return PROCESSING_STATUS_LABELS[status];
}

/** 状態の文字の色（03_ui_policy.md の「4.」の「色」の注） */
export const PROCESSING_STATUS_TONES: Readonly<Record<ProcessingStatus, StatusTone>> = {
  pending: 'warning',
  processing: 'warning',
  ready: 'success',
  error: 'danger',
};
