import type { KnowledgeDocumentStatus, UserRole } from './types';

// 管理画面の表示の形（ロール・状態・モデルのサイズ。日時は services/text/dateTime.ts、件数は services/text/countFormat.ts）

/** ロールの表示 */
export function roleLabel(role: UserRole): string {
  return role === 'admin' ? '管理者' : '一般';
}

/** ユーザーの状態の表示 */
export function activeLabel(isActive: boolean): string {
  return isActive ? '有効' : '無効';
}

/** プロジェクトの状態の表示 */
export function archivedLabel(isArchived: boolean): string {
  return isArchived ? 'アーカイブ済み' : '利用中';
}

const MEBIBYTE = 1024 * 1024;

/** モデルのサイズ（バイト）を「379.4 MB」の形にする。1024 MB 以上は「2.1 GB」の形 */
export function formatModelSize(bytes: number): string {
  const megabytes = bytes / MEBIBYTE;
  const shown = megabytes.toFixed(1);
  // 丸めたあとに 1024 MB になるとき（1023.95 MB 以上）も GB で表示する
  if (Number(shown) >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`;
  return `${shown} MB`;
}

const DOCUMENT_STATUS_LABELS: Record<KnowledgeDocumentStatus, string> = {
  pending: '待機中',
  processing: '処理中',
  ready: '完了',
  error: 'エラー',
};

/** 文書の状態の表示 */
export function documentStatusLabel(status: KnowledgeDocumentStatus): string {
  return DOCUMENT_STATUS_LABELS[status];
}
