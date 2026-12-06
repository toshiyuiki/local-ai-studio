import Button from '../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../components/ui/ConfirmDialog';
import Icon from '../../components/ui/Icon';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import StatusText from '../../components/ui/StatusText';
import type { VoiceGenerationItem } from './voiceGenerationList';

/** 一覧の取得の状態（読み込めたときは null） */
export type VoiceGenerationListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type VoiceGenerationListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: VoiceGenerationListStatus | null;
  /** 生成（新しい順） */
  items: readonly VoiceGenerationItem[];
  /** 一覧の上に出すエラー（取り消し・削除の失敗。なければ null） */
  message: string | null;
  /** 取り消し・削除を送っている生成（その生成のボタンを押せなくする。なければ null） */
  busyId: number | null;
  /** 生成がないときの文言 */
  emptyMessage: string;
  onReload: () => void;
  onCancel: (id: number) => void;
  onReuse: (id: number) => void;
  onDelete: (id: number) => void;
  /** 削除の確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
};

function VoiceGenerationItemView({
  item,
  busy,
  props,
}: {
  item: VoiceGenerationItem;
  busy: boolean;
  props: VoiceGenerationListViewProps;
}) {
  return (
    <li className={`voice-generation voice-generation--${item.status}`}>
      <div className="voice-generation__header">
        <StatusText tone={item.statusTone} className="voice-generation__status">
          {item.statusText}
        </StatusText>
        <span className="voice-generation__date">
          {item.createdAt}
          {item.audio?.duration && `（${item.audio.duration}）`}
        </span>
      </div>
      <p className="voice-generation__text">{item.text}</p>
      <p className="voice-generation__summary">{item.summary}</p>
      {item.audio && (
        // 押すまで読み込まない（preload="none"）
        <audio
          className="voice-generation__audio"
          controls
          preload="none"
          src={item.audio.src}
          aria-label={`${item.text} を再生`}
        />
      )}
      <div className="voice-generation__actions">
        {item.canCancel && (
          <Button onClick={() => props.onCancel(item.id)} disabled={busy}>
            取り消す
          </Button>
        )}
        {item.audio && (
          <a className="button" href={item.audio.src} download={item.audio.fileName}>
            <Icon name="download" />
            ダウンロード
          </a>
        )}
        {item.canReuse && (
          <>
            <Button onClick={() => props.onReuse(item.id)}>同じ設定で入力</Button>
            <Button
              variant="danger"
              onClick={() => props.onDelete(item.id)}
              disabled={busy}
              icon="delete"
            >
              削除
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function content(props: VoiceGenerationListViewProps) {
  if (props.status?.kind === 'loading') {
    return <LoadingText />;
  }
  if (props.status?.kind === 'error') {
    return (
      <ReloadableError
        className="voice-generations__error"
        message={props.status.message}
        onReload={props.onReload}
      />
    );
  }
  if (props.items.length === 0) {
    return <p className="voice-generations__empty">{props.emptyMessage}</p>;
  }
  return (
    <ul className="voice-generations__list">
      {props.items.map((item) => (
        <VoiceGenerationItemView
          key={item.id}
          item={item}
          busy={props.busyId === item.id}
          props={props}
        />
      ))}
    </ul>
  );
}

// ボイスの生成の一覧の表示（1A_screen_voice.md の「3.」の「生成の一覧」）
export default function VoiceGenerationListView(props: VoiceGenerationListViewProps) {
  return (
    <section className="voice-generations" aria-label="生成の一覧">
      <h2 className="voice-generations__title">生成の一覧</h2>
      {props.message && <Message kind="error">{props.message}</Message>}
      {content(props)}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
