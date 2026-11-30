import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type {
  ConversationLoadStatus,
  ConversationMessageItem,
} from '../../services/conversation/conversationModel';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import LoadingText from '../ui/LoadingText';
import Message from '../ui/Message';
import ReloadableError from '../ui/ReloadableError';
import ConversationComposerView, {
  type ConversationComposerViewProps,
} from './ConversationComposerView';
import ConversationMessageListView from './ConversationMessageListView';

export type ConversationViewProps = {
  /** 取得中・見つからない・エラーの表示（表示できるときは null。判定は conversationModel の toConversationLoadStatus） */
  status: ConversationLoadStatus | null;
  /** 新しい会話の画面のアドレス（見つからないときのリンク） */
  newConversationPath: string;
  onReload: () => void;
  /** 新しい会話のときの見出し（「チャット」「RAG」） */
  newConversationTitle: string;
  /** 会話のタイトルと操作（新しい会話のときは null で、出さない） */
  header: {
    title: string;
    /** 「名前を変更」「削除」を押せるか（応答の作成中は押せない） */
    actionsEnabled: boolean;
  } | null;
  /** タイトルの下に出す文言（RAG の「ナレッジ：○○」。なければ null） */
  subtitle: string | null;
  /** メインの上に出すエラー（削除の失敗など。なければ null） */
  pageError: string | null;
  /** 表示するメッセージ（古い順） */
  messages: readonly ConversationMessageItem[];
  /** メッセージがないときの文言（出さなければ null） */
  emptyMessage: string | null;
  /** 応答を待っているときの文言 */
  waitingMessage: string;
  /** 応答の下に出す文言（error の行の detail、受信が途切れたとき。なければ null） */
  streamNotice: string | null;
  /** 入力欄（送れないときは null） */
  composer: ConversationComposerViewProps | null;
  /** 送れないときに入力欄の場所に出す文言（使える LLM・ナレッジがないなど） */
  composerUnavailableMessage: string;
  onRename: () => void;
  onDelete: () => void;
  /** 削除の確認のダイアログ（開いていなければ null） */
  deleteConfirm: { message: string; busy: boolean } | null;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  /** タイトルの変更のダイアログ（Page が組み立てて渡す。開いていなければ null） */
  renameDialog?: ReactNode;
};

/** 取得中・見つからない・エラーのときの表示 */
function StatusContent({
  status,
  newConversationPath,
  onReload,
}: {
  status: ConversationLoadStatus;
  newConversationPath: string;
  onReload: () => void;
}) {
  switch (status.kind) {
    case 'loading':
      return <LoadingText />;
    case 'notFound':
      return (
        <section>
          <h1>会話が見つかりません</h1>
          <p>
            <Link to={newConversationPath}>新しい会話を始める</Link>
          </p>
        </section>
      );
    case 'error':
      return <ReloadableError message={status.message} onReload={onReload} />;
  }
}

// 会話の画面の表示（チャット・RAG チャットで共通。12_screen_chat.md・13_screen_rag.md の「3.」）：
// 会話のタイトルと操作、メッセージの一覧、入力欄
export default function ConversationView(props: ConversationViewProps) {
  if (props.status) {
    return (
      <StatusContent
        status={props.status}
        newConversationPath={props.newConversationPath}
        onReload={props.onReload}
      />
    );
  }

  return (
    <section className="chat">
      {/* 会話の見出し（タイトル・操作・RAG のナレッジ）。下の罫線でメッセージの一覧と分ける（17_screen_layout.md の「6.」） */}
      <div className="chat__head">
        {props.header ? (
          <div className="chat__header">
            <h1 className="chat__title">{props.header.title}</h1>
            <div className="chat__actions">
              <Button onClick={props.onRename} disabled={!props.header.actionsEnabled} icon="edit">
                名前を変更
              </Button>
              <Button
                variant="danger"
                onClick={props.onDelete}
                disabled={!props.header.actionsEnabled}
                icon="delete"
              >
                削除
              </Button>
            </div>
          </div>
        ) : (
          <h1 className="chat__title">{props.newConversationTitle}</h1>
        )}
        {props.subtitle && <p className="chat__subtitle">{props.subtitle}</p>}
      </div>
      {props.pageError && <Message kind="error">{props.pageError}</Message>}
      <ConversationMessageListView
        items={props.messages}
        emptyMessage={props.emptyMessage}
        waitingMessage={props.waitingMessage}
      />
      {props.streamNotice && (
        <Message kind="error" className="chat__notice">
          {props.streamNotice}
        </Message>
      )}
      {props.composer ? (
        <ConversationComposerView {...props.composer} />
      ) : (
        <Message kind="info">{props.composerUnavailableMessage}</Message>
      )}
      {props.deleteConfirm && (
        <ConfirmDialog
          title="会話を削除"
          message={props.deleteConfirm.message}
          confirmLabel="削除する"
          danger
          busy={props.deleteConfirm.busy}
          onConfirm={props.onDeleteConfirm}
          onCancel={props.onDeleteCancel}
        />
      )}
      {props.renameDialog}
    </section>
  );
}
