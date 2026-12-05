import Button from '../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../components/ui/ConfirmDialog';
import Icon from '../../components/ui/Icon';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import StatusText from '../../components/ui/StatusText';
import type { SoundGenerationItem } from './soundGenerationList';

/** 一覧の取得の状態（読み込めたときは null） */
export type SoundGenerationListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type SoundGenerationListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: SoundGenerationListStatus | null;
  /** 生成（新しい順） */
  items: readonly SoundGenerationItem[];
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

function SoundGenerationItemView({
  item,
  busy,
  props,
}: {
  item: SoundGenerationItem;
  busy: boolean;
  props: SoundGenerationListViewProps;
}) {
  return (
    <li className={`sound-generation sound-generation--${item.status}`}>
      <div className="sound-generation__header">
        <StatusText tone={item.statusTone} className="sound-generation__status">
          {item.statusText}
        </StatusText>
        <span className="sound-generation__date">{item.createdAt}</span>
      </div>
      <p className="sound-generation__prompt">{item.prompt}</p>
      <p className="sound-generation__summary">{item.summary}</p>
      {item.audio && (
        // 押すまで読み込まない（preload="none"）
        <audio
          className="sound-generation__audio"
          controls
          preload="none"
          src={item.audio.src}
          aria-label={`${item.prompt} を再生`}
        />
      )}
      <div className="sound-generation__actions">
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

function content(props: SoundGenerationListViewProps) {
  if (props.status?.kind === 'loading') {
    return <LoadingText />;
  }
  if (props.status?.kind === 'error') {
    return (
      <ReloadableError
        className="sound-generations__error"
        message={props.status.message}
        onReload={props.onReload}
      />
    );
  }
  if (props.items.length === 0) {
    return <p className="sound-generations__empty">{props.emptyMessage}</p>;
  }
  return (
    <ul className="sound-generations__list">
      {props.items.map((item) => (
        <SoundGenerationItemView
          key={item.id}
          item={item}
          busy={props.busyId === item.id}
          props={props}
        />
      ))}
    </ul>
  );
}

// 効果音の生成の一覧の表示（19_screen_sound.md の「3.」の「生成の一覧」）
export default function SoundGenerationListView(props: SoundGenerationListViewProps) {
  return (
    <section className="sound-generations" aria-label="生成の一覧">
      <h2 className="sound-generations__title">生成の一覧</h2>
      {props.message && <Message kind="error">{props.message}</Message>}
      {content(props)}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
