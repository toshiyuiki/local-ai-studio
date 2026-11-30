import { documentStatusLabel } from '../../../services/admin/format';
import { formatCount } from '../../../services/text/countFormat';
import { formatDateTime } from '../../../services/text/dateTime';
import type { StatusTone } from '../../../services/text/statusTone';
import type { KnowledgeDocument, KnowledgeDocumentStatus } from '../../../services/admin/types';

// ナレッジの詳細の「文書」の区画で使う Model（13_screen_rag.md の「2.」の「文書の表」）

/** 文書の表の行 */
export type KnowledgeDocumentRow = {
  id: number;
  name: string;
  /** 文字数（「12,034」の形） */
  charCount: string;
  /** チャンク数（完了のときだけ数。ほかは「ー」） */
  chunkCount: string;
  /** 「待機中」「処理中」「完了」「エラー」 */
  status: string;
  /** 状態の文字の色（待機中・処理中は warning、完了は success、エラーは danger） */
  statusTone: StatusTone;
  /** エラーの理由（エラーのときだけ。なければ null） */
  errorMessage: string | null;
  /** 登録日時（「2026-11-13 10:00」の形） */
  createdAt: string;
  /** 「やり直す」を出すか（エラーのとき） */
  canRetry: boolean;
};

/** 状態の文字の色（03_ui_policy.md の「4.」の「色」の注） */
const STATUS_TONES: Record<KnowledgeDocumentStatus, StatusTone> = {
  pending: 'warning',
  processing: 'warning',
  ready: 'success',
  error: 'danger',
};

/** 埋め込みを待っている・処理している文書がある間、文書の一覧を取り直す間隔（ミリ秒） */
export const DOCUMENTS_POLL_INTERVAL_MS = 3000;

/** 待機中・処理中の文書が1つでもあるか（あれば、文書の一覧を取り直し続ける） */
export function hasInProgressDocuments(
  documents: readonly KnowledgeDocument[] | undefined,
): boolean {
  return (documents ?? []).some(
    (document) => document.status === 'pending' || document.status === 'processing',
  );
}

/** 文書の表の行を作る */
export function toDocumentRow(document: KnowledgeDocument): KnowledgeDocumentRow {
  return {
    id: document.id,
    name: document.name,
    charCount: formatCount(document.char_count),
    // チャンク数は、完了したときだけ出す（ほかは 0 のため）
    chunkCount: document.status === 'ready' ? formatCount(document.chunk_count) : 'ー',
    status: documentStatusLabel(document.status),
    statusTone: STATUS_TONES[document.status],
    errorMessage: document.status === 'error' ? document.error_message : null,
    createdAt: formatDateTime(document.created_at),
    canRetry: document.status === 'error',
  };
}

/** 文書を削除する確認の文言 */
export function deleteDocumentConfirmMessage(name: string): string {
  return `「${name}」を削除します。過去の RAG の回答の根拠は残ります`;
}

/** ファイルごとの登録の結果の文言（「○○：登録しました」「○○：（理由）」） */
export function uploadResultText(fileName: string, reason: string | null): string {
  return `${fileName}：${reason ?? '登録しました'}`;
}

/** 「文書」の区画に渡す値 */
export type KnowledgeDocumentsSectionProps = {
  knowledgeBaseId: number;
};
