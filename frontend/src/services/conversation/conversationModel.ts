import { ApiError } from '../../api/client';
import {
  isLoadingQuery,
  isNotFoundError,
  toLoadErrorMessage,
  type QueryState,
} from '../errors/loadErrors';
import { conversationTitle } from './format';
import type { ChatMessageStatus } from '../chat/types';
import type { MessageSource } from '../rag/types';
import { parseRouteId } from '../routing/routeParams';
import type { ConversationMessage, ConversationStreamLine } from './types';

// 会話の画面（チャット・RAG チャット）で共通の Model（文言、表示するメッセージの組み立て、ストリーミングの行の反映、
// 会話の取得の状態、送信のエラーの扱い）。12_screen_chat.md の「3.」、13_screen_rag.md の「3.」。
// （feature/3-chat では pages/chat/chatModel.ts。feature/4-rag-chat で RAG と共通にするため移した）
// 会話の一覧（右のカラム）でも使うもの（会話の名前、読み込みのエラー）は、同じ services/conversation/ の format.ts・errorMessages.ts に置く

/**
 * 画面のアドレスが指す会話。
 * null：新しい会話（/chat）、数値：その会話、'invalid'：ID の形が正しくない
 */
export type ConversationKey = number | null | 'invalid';

/** 画面のアドレスの会話の ID を読む */
export function toConversationKey(value: string | undefined): ConversationKey {
  if (value === undefined) return null;
  return parseRouteId(value) ?? 'invalid';
}

/** 新しい会話で、まだメッセージがないときの文言 */
export const EMPTY_CONVERSATION_MESSAGE = 'メッセージを入力して会話を始めましょう';

/** 使える LLM がないときの文言 */
export const NO_LLM_MESSAGE =
  'このプロジェクトで使える LLM がありません。管理者に設定を依頼してください';

/** 応答の最初の文字が届くまでの文言 */
export const WAITING_MESSAGE = '応答を待っています…';

/** ストリーミングの途中で通信が切れたとき（停止以外）の文言 */
export const STREAM_INTERRUPTED_MESSAGE = '応答の受信が途切れました';

/** 応答に添える文言（停止した・エラーのとき） */
export function statusNote(status: ChatMessageStatus): string | null {
  switch (status) {
    case 'interrupted':
      return '（停止しました）';
    case 'error':
      return '（エラーで応答を作れませんでした）';
    case 'completed':
      return null;
  }
}

/**
 * モデルの最初の値。
 * この会話で最後に使ったモデルが、今も許可されていればそれ。なければ許可している LLM の先頭。
 * 許可している LLM がなければ null
 */
export function chooseDefaultModel(
  allowedModels: readonly string[],
  messages: readonly ConversationMessage[] | undefined,
): string | null {
  const lastUsed = messages?.at(-1)?.model;
  if (lastUsed !== undefined && allowedModels.includes(lastUsed)) return lastUsed;
  return allowedModels[0] ?? null;
}

/** 根拠を探している間（sources の行が届くまで）の文言（RAG） */
export const SEARCHING_SOURCES_MESSAGE = '文書を探しています…';

/** 根拠が0件の応答に出す文言（RAG） */
export const NO_SOURCES_MESSAGE = '参考にした文書はありません';

/** 応答の根拠の表示（RAG。13_screen_rag.md の「3.」） */
export type MessageSourcesItem =
  /** 根拠を探している（sources の行が届く前） */
  | { kind: 'searching'; message: string }
  /** 根拠が0件 */
  | { kind: 'none'; message: string }
  /** 根拠の一覧（開け閉めできる形で出す） */
  | {
      kind: 'list';
      /** 「参考にした文書（○件）」 */
      summary: string;
      /** 順位の順 */
      items: readonly { key: string; title: string; content: string }[];
    };

/** 画面に表示する1件のメッセージ */
export type ConversationMessageItem = {
  /** React の key */
  key: string;
  role: 'user' | 'assistant';
  content: string;
  /** 応答の上に出すモデル名（ユーザーのメッセージは null） */
  model: string | null;
  /** 応答に添える文言（「（停止しました）」など。なければ null） */
  note: string | null;
  /** 応答の最初の文字を待っているか（「応答を待っています…」を出す） */
  waiting: boolean;
  /** 応答の根拠（RAG の応答だけ。出さなければ null か省略） */
  sources?: MessageSourcesItem | null;
};

/** 応答を作成中のやり取り（ストリーミングで届いた内容） */
export type LiveExchange = {
  /** 選んだモデル */
  model: string;
  /** 保存したユーザーのメッセージ（start の行が届くまでは null） */
  userMessage: ConversationMessage | null;
  /** ここまでに届いた応答の文字 */
  assistantText: string;
  /** 保存した応答（done・error の行が届いたら入る） */
  assistantMessage: ConversationMessage | null;
  /** 届いた根拠（RAG の sources の行。届くまでは省略） */
  sources?: readonly MessageSource[];
};

/** 作成中のやり取りの段階（sending：start の行を待っている、streaming：応答を受信中、finishing：終わって会話を取り直している） */
export type LivePhase = 'sending' | 'streaming' | 'finishing';

/**
 * ストリーミングの1行を、作成中のやり取りに反映する。
 * start：ユーザーのメッセージを入れて受信中にする。sources：根拠を入れる（RAG）。delta：応答の文字を足す。
 * done・error：保存した応答を入れて、終わりの段階にする
 */
export function applyStreamLine<T extends LiveExchange & { phase: LivePhase }>(
  state: T,
  line: ConversationStreamLine,
): T {
  switch (line.type) {
    case 'start':
      return { ...state, phase: 'streaming', userMessage: line.user_message };
    case 'sources':
      return { ...state, sources: line.sources };
    case 'delta':
      return { ...state, assistantText: state.assistantText + line.content };
    case 'done':
    case 'error':
      return { ...state, phase: 'finishing', assistantMessage: line.assistant_message };
  }
}

/** 最後の行（done・error）か */
export function isFinalStreamLine(line: ConversationStreamLine): boolean {
  return line.type === 'done' || line.type === 'error';
}

/** 根拠の見出し（「[1] 文書名」。削除した文書には「（削除済み）」を添える） */
export function sourceTitle(source: MessageSource): string {
  const deleted = source.document_id === null ? '（削除済み）' : '';
  return `[${source.rank}] ${source.document_name}${deleted}`;
}

/** 根拠の一覧の表示（0件なら「参考にした文書はありません」） */
export function toSourcesItem(sources: readonly MessageSource[]): MessageSourcesItem {
  if (sources.length === 0) return { kind: 'none', message: NO_SOURCES_MESSAGE };
  return {
    kind: 'list',
    summary: `参考にした文書（${sources.length}件）`,
    items: [...sources]
      .sort((a, b) => a.rank - b.rank)
      .map((source) => ({
        key: `source-${source.rank}`,
        title: sourceTitle(source),
        content: source.content,
      })),
  };
}

/**
 * 保存した応答の根拠の表示。
 * 根拠が空で、完了していない応答（error・interrupted）には何も出さない。
 * エラーや停止で根拠を探す前に終わったのか、探して0件だったのかを、保存した値からは区別できないため
 * （検索していないのに「参考にした文書はありません」と出さない。13_screen_rag.md の「6.」）
 */
export function savedSourcesItem(message: ConversationMessage): MessageSourcesItem | null {
  const sources = message.sources ?? [];
  if (sources.length === 0 && message.status !== 'completed') return null;
  return toSourcesItem(sources);
}

/** 保存したメッセージを、表示する形にする（withSources：応答の根拠を出すか。RAG だけ） */
function toItem(message: ConversationMessage, withSources: boolean): ConversationMessageItem {
  const item: ConversationMessageItem = {
    key: `message-${message.id}`,
    role: message.role,
    content: message.content,
    model: message.role === 'assistant' ? message.model : null,
    note: message.role === 'assistant' ? statusNote(message.status) : null,
    waiting: false,
  };
  if (withSources && message.role === 'assistant') item.sources = savedSourcesItem(message);
  return item;
}

/**
 * 表示するメッセージを組み立てる。
 * 取得した会話のメッセージ（古い順）の後ろに、作成中のやり取りを足す。
 * 取り直した会話に、作成中のやり取りのメッセージがもう入っていれば、重ねて出さない（ID で比べる）
 * @param withSources 応答の根拠を出すか（RAG だけ true）。作成中の応答は、sources の行が届くまで「文書を探しています…」
 */
export function buildMessageItems(
  saved: readonly ConversationMessage[],
  live: LiveExchange | null,
  withSources = false,
): ConversationMessageItem[] {
  const items = saved.map((message) => toItem(message, withSources));
  if (!live || !live.userMessage) return items;

  const savedIds = new Set(saved.map((message) => message.id));
  if (!savedIds.has(live.userMessage.id)) items.push(toItem(live.userMessage, withSources));
  if (live.assistantMessage) {
    if (!savedIds.has(live.assistantMessage.id)) {
      items.push(toItem(live.assistantMessage, withSources));
    }
  } else {
    const item: ConversationMessageItem = {
      key: 'live-assistant',
      role: 'assistant',
      content: live.assistantText,
      model: live.model,
      note: null,
      waiting: live.assistantText === '',
    };
    if (withSources) {
      item.sources = live.sources
        ? toSourcesItem(live.sources)
        : { kind: 'searching', message: SEARCHING_SOURCES_MESSAGE };
    }
    items.push(item);
  }
  return items;
}

/** 送信のエラー（ストリーミングが始まる前）のときにすること */
export type SendErrorAction = {
  /** 入力欄の上に出す文言（なければ null） */
  message: string | null;
  /** プロジェクトの情報を取り直すか（許可・機能・メンバーが変わったため） */
  refetchProject: boolean;
  /** 「会話が見つかりません」の表示に変えるか */
  notFound: boolean;
};

/** 送信のエラー（ストリーミングが始まる前）を、画面ですることに変える（12_screen_chat.md の「3.」の表、13_screen_rag.md の「3.」） */
export function toSendErrorAction(error: unknown): SendErrorAction {
  if (!(error instanceof ApiError)) {
    return {
      message: '送信できませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
      notFound: false,
    };
  }
  switch (error.status) {
    case 400:
      // 許可していないモデル（管理者が許可を変えた）。RAG では、会話のナレッジが使えなくなったときも 400
      return {
        message: error.detail ?? '送信できませんでした（400）',
        refetchProject: true,
        notFound: false,
      };
    case 403:
      // チャット・RAG が無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
      return { message: error.detail ?? null, refetchProject: true, notFound: false };
    case 404:
      // 会話がない。プロジェクトが見つからない（メンバーから外れた）ときも 404 のため、プロジェクトも取り直す
      return { message: null, refetchProject: true, notFound: true };
    case 401:
      // 期限切れ（api/client.ts がログイン画面へ移す）
      return { message: null, refetchProject: false, notFound: false };
    case 409:
      return {
        message: error.detail ?? '送信できませんでした（409）',
        refetchProject: false,
        notFound: false,
      };
    default:
      return {
        message: `送信できませんでした（${error.status}）`,
        refetchProject: false,
        notFound: false,
      };
  }
}

/** 会話の取得の状態（表示できるときは null） */
export type ConversationLoadStatus =
  { kind: 'loading' } | { kind: 'notFound' } | { kind: 'error'; message: string };

/** 会話の取得の状態の判定に使う値（TanStack Query の useQuery の結果の一部。形は services/errors/loadErrors.ts と同じ） */
export type ConversationQueryState = QueryState;

/**
 * 会話の取得の状態を、表示の状態に変える
 * @param routeKey 画面のアドレスが指す会話
 * @param missingConversationId 送信のエラー（404）で、ないと分かった会話の ID（なければ null）
 * @param loaded 会話の内容を表示できるか（取得した内容があるか）
 */
export function toConversationLoadStatus(
  routeKey: ConversationKey,
  missingConversationId: number | null,
  loaded: boolean,
  query: ConversationQueryState,
): ConversationLoadStatus | null {
  if (routeKey === 'invalid') return { kind: 'notFound' };
  if (routeKey === null) return null;
  if (routeKey === missingConversationId) return { kind: 'notFound' };
  if (loaded && !query.isError) return null;
  if (isLoadingQuery(query)) return { kind: 'loading' };
  if (isNotFoundError(query.error)) return { kind: 'notFound' };
  return { kind: 'error', message: toLoadErrorMessage(query.error, '会話') };
}

/**
 * タイトルの変更・削除に失敗したときの文言（API のメッセージがあればそれを使う）
 * @param action 「保存」「削除」など（「〜できませんでした」の前の部分）
 */
export function toMutationErrorMessage(error: unknown, action: string): string {
  if (error instanceof ApiError) {
    return error.detail ?? `${action}できませんでした（${error.status}）`;
  }
  return `${action}できませんでした（サーバーに接続できませんでした）`;
}

/** 削除の確認の文言 */
export function deleteConfirmMessage(conversation: { title: string | null }): string {
  return `「${conversationTitle(conversation)}」を削除します。元に戻すことはできません`;
}
