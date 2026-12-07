import type { PeriodKind } from '../period/period';
import type { AuditAction, AuditLog } from './types';

// 操作ログの表示の組み立て（15_screen_usage_audit.md の「3.」の表）と、絞り込みの選択肢

/** 操作の日本語（24_api_usage_audit.md の「4.」の表の「操作」の列の文言） */
const ACTION_LABELS: Record<AuditAction, string> = {
  'auth.login': 'ログイン',
  'auth.login_failed': 'ログインの失敗',
  'auth.logout': 'ログアウト',
  'auth.password_change': '自分のパスワードの変更',
  'admin.user.create': 'ユーザーの作成',
  'admin.user.update': 'ユーザーの変更',
  'admin.project.create': 'プロジェクトの作成',
  'admin.project.update': 'プロジェクトの変更',
  'admin.member.add': 'メンバーの追加',
  'admin.member.remove': 'メンバーから外す',
  'admin.project_llm_models.update': '利用できる LLM の設定',
  'admin.project_image_models.update': '利用できる画像生成モデルの設定',
  'admin.project_loras.update': '利用できる LoRA の設定',
  'admin.project_knowledge_bases.update': '利用できるナレッジの設定',
  'admin.knowledge_base.create': 'ナレッジの作成',
  'admin.knowledge_base.update': 'ナレッジの変更',
  'admin.document.create': '文書の登録',
  'admin.document.delete': '文書の削除',
  'admin.document.retry': '埋め込みのやり直し',
  'chat.conversation.create': 'チャットの会話の作成',
  'chat.conversation.update': 'チャットの会話のタイトルの変更',
  'chat.conversation.delete': 'チャットの会話の削除',
  'chat.message.send': 'チャットの送信',
  'rag.conversation.create': 'RAG の会話の作成',
  'rag.conversation.update': 'RAG の会話のタイトルの変更',
  'rag.conversation.delete': 'RAG の会話の削除',
  'rag.message.send': 'RAG の送信',
  'image.generation.create': '画像の生成の作成',
  'image.generation.cancel': '生成の取り消し',
  'image.generation.delete': '生成の削除',
  // フェーズ24（21_api_llm_chat.md の「9.」）
  'admin.llm_model.import': 'LLM の取り込み',
  'admin.llm_model.delete': 'LLM の削除',
  // フェーズ7（25_api_image_search.md の「7.」）
  'admin.project_image_libraries.update': '利用できる画像ライブラリの設定',
  'admin.image_library.create': '画像ライブラリの作成',
  'admin.image_library.update': '画像ライブラリの変更',
  'admin.library_image.create': '画像の登録',
  'admin.library_image.delete': '画像の削除',
  'admin.library_image.retry': '特徴のやり直し',
  'image_search.search': '画像検索',
  // フェーズ9（26_api_model3d.md の「6.」）
  'model3d.item.create': '3D モデルの作成',
  'model3d.item.update': '3D モデルの名前の変更',
  'model3d.item.delete': '3D モデルの削除',
  // フェーズ10（27_api_sound.md の「7.」）
  'sound.generation.create': '効果音の生成の作成',
  'sound.generation.cancel': '効果音の生成の取り消し',
  'sound.generation.delete': '効果音の生成の削除',
  // フェーズ11（28_api_voice.md の「7.」）
  'voice.generation.create': 'ボイスの生成の作成',
  'voice.generation.cancel': 'ボイスの生成の取り消し',
  'voice.generation.delete': 'ボイスの生成の削除',
};

/** 操作の日本語。一覧にない操作（backend が先に増やしたなど）は、action をそのまま返す */
export function auditActionLabel(action: string): string {
  return (ACTION_LABELS as Record<string, string>)[action] ?? action;
}

/** 操作ログの期間の選択肢（既定は「すべて」で、期間を送らない。利用状況は pages/usage/usageModel.ts） */
export const AUDIT_LOG_PERIOD_KINDS: readonly PeriodKind[] = [
  'all',
  'thisMonth',
  'lastMonth',
  'custom',
];

/** 操作の種類の絞り込みの選択肢（value は action の前方一致に使う。「すべて」は空） */
export const AUDIT_ACTION_CATEGORIES: readonly { value: string; label: string }[] = [
  { value: '', label: 'すべて' },
  { value: 'auth.', label: 'ログイン' },
  { value: 'admin.', label: '管理' },
  { value: 'chat.', label: 'チャット' },
  { value: 'rag.', label: 'RAG' },
  { value: 'image.', label: '画像生成' },
  { value: 'image_search.', label: '画像検索' },
  { value: 'model3d.', label: '3D モデル' },
  { value: 'sound.', label: '効果音' },
  { value: 'voice.', label: 'ボイス' },
];

/** 対象の種類の日本語（34_data_usage_audit.md の「1.」の target_type） */
const TARGET_TYPE_LABELS: Record<string, string> = {
  user: 'ユーザー',
  project: 'プロジェクト',
  knowledge_base: 'ナレッジ',
  document: '文書',
  conversation: '会話',
  image_generation: '画像生成',
  // フェーズ7（25_api_image_search.md の「7.」）
  image_library: '画像ライブラリ',
  library_image: 'ライブラリの画像',
  // フェーズ9（26_api_model3d.md の「6.」）
  model3d_item: '3D モデル',
  // フェーズ10（27_api_sound.md の「7.」）
  sound_generation: '効果音',
  // フェーズ11（28_api_voice.md の「7.」）
  voice_generation: 'ボイス',
};

/** 対象を「会話 #12」の形にする。ないときは空 */
export function auditTargetLabel(log: Pick<AuditLog, 'target_type' | 'target_id'>): string {
  if (log.target_type === null) return '';
  const typeLabel = TARGET_TYPE_LABELS[log.target_type] ?? log.target_type;
  return log.target_id === null ? typeLabel : `${typeLabel} #${log.target_id}`;
}

/** ユーザーを「表示名（ログイン ID）」の形にする。ユーザーがいないときはログイン ID だけ */
export function auditUserLabel(log: Pick<AuditLog, 'login_id' | 'display_name'>): string {
  return log.display_name === null ? log.login_id : `${log.display_name}（${log.login_id}）`;
}

/** detail の値を文字列にする（配列は「[a, b]」、入れ子のオブジェクトは「{項目: 値}」の形） */
function formatDetailValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return `[${value.map(formatDetailValue).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(
      ([key, item]) => `${key}: ${formatDetailValue(item)}`,
    );
    return `{${entries.join(', ')}}`;
  }
  return String(value);
}

/** detail を「項目: 値」の形で並べる（「、」で区切る）。空のときは空 */
export function formatAuditDetail(detail: AuditLog['detail']): string {
  return Object.entries(detail)
    .map(([key, value]) => `${key}: ${formatDetailValue(value)}`)
    .join('、');
}
