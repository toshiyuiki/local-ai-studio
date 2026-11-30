import { useLayoutEffect, useRef } from 'react';
import type {
  ConversationMessageItem,
  MessageSourcesItem,
} from '../../services/conversation/conversationModel';
import Icon from '../ui/Icon';

export type ConversationMessageListViewProps = {
  /** 表示するメッセージ（古い順） */
  items: readonly ConversationMessageItem[];
  /** メッセージがないときの文言（出さなければ null） */
  emptyMessage: string | null;
  /** 応答の最初の文字を待っているときの文言 */
  waitingMessage: string;
};

// 一番下にいるとみなす、下端からの距離（px）
const BOTTOM_THRESHOLD = 40;

/** 応答の根拠（RAG）。一覧は開け閉めできる形（最初は閉じる） */
function SourcesContent({ sources }: { sources: MessageSourcesItem }) {
  switch (sources.kind) {
    case 'searching':
      return (
        <p className="chat-message__sources-status" role="status">
          {sources.message}
        </p>
      );
    case 'none':
      return <p className="chat-message__sources-status">{sources.message}</p>;
    case 'list':
      return (
        <details className="chat-message__sources">
          <summary>{sources.summary}</summary>
          <ol className="chat-message__source-list">
            {sources.items.map((source) => (
              <li key={source.key} className="chat-message__source">
                <p className="chat-message__source-title">
                  <Icon name="description" />
                  {source.title}
                </p>
                <p className="chat-message__source-content">{source.content}</p>
              </li>
            ))}
          </ol>
        </details>
      );
  }
}

// メッセージの一覧の表示（チャット・RAG チャットで共通）。
// 新しいメッセージ・文字が増えたら一番下まで動かす。ユーザーが上に戻して読んでいるときは動かさない
// （スクロールの位置は表示だけに関わる状態のため、View の中で扱う）。
// RAG の応答には、下に根拠を出す。根拠を探している間は「応答を待っています…」の代わりに「文書を探しています…」を出す
export default function ConversationMessageListView({
  items,
  emptyMessage,
  waitingMessage,
}: ConversationMessageListViewProps) {
  const listRef = useRef<HTMLDivElement>(null);
  // 一番下を表示しているか（最初は一番下とみなす）
  const atBottomRef = useRef(true);

  function handleScroll() {
    const list = listRef.current;
    if (!list) return;
    atBottomRef.current =
      list.scrollHeight - list.scrollTop - list.clientHeight <= BOTTOM_THRESHOLD;
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && atBottomRef.current) list.scrollTop = list.scrollHeight;
  }, [items]);

  return (
    <div ref={listRef} className="chat__messages" onScroll={handleScroll}>
      {items.length === 0 && emptyMessage && <p className="chat__empty">{emptyMessage}</p>}
      <ol className="chat__message-list" aria-label="メッセージの一覧">
        {items.map((item) => {
          const searching = item.sources?.kind === 'searching';
          return (
            <li
              key={item.key}
              className={`chat-message chat-message--${item.role}`}
              aria-label={item.role === 'user' ? 'あなた' : '応答'}
            >
              {item.model && <span className="chat-message__model">{item.model}</span>}
              {item.waiting ? (
                !searching && (
                  <p className="chat-message__waiting" role="status">
                    {waitingMessage}
                  </p>
                )
              ) : (
                <p className="chat-message__content">{item.content}</p>
              )}
              {item.note && <p className="chat-message__note">{item.note}</p>}
              {item.sources && <SourcesContent sources={item.sources} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
