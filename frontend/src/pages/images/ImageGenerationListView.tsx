import Button from '../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../components/ui/ConfirmDialog';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import StatusText from '../../components/ui/StatusText';
import type { GenerationItem } from './imageGenerationList';

/** 一覧の取得の状態（読み込めたときは null） */
export type GenerationListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type ImageGenerationListViewProps = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: GenerationListStatus | null;
  /** 生成（新しい順） */
  items: readonly GenerationItem[];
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

function GenerationItemView({
  item,
  busy,
  props,
}: {
  item: GenerationItem;
  busy: boolean;
  props: ImageGenerationListViewProps;
}) {
  return (
    <li className={`image-generation image-generation--${item.status}`}>
      <div className="image-generation__header">
        <StatusText tone={item.statusTone} className="image-generation__status">
          {item.statusText}
        </StatusText>
        <span className="image-generation__date">{item.createdAt}</span>
      </div>
      {item.images.length > 0 && (
        <div className="image-generation__images">
          {item.images.map((image) => (
            <a key={image.id} href={image.src} target="_blank" rel="noopener noreferrer">
              <img
                className="image-generation__image"
                src={image.src}
                alt={image.alt}
                loading="lazy"
              />
            </a>
          ))}
        </div>
      )}
      <p className="image-generation__prompt">{item.prompt}</p>
      <p className="image-generation__summary">{item.summary}</p>
      <div className="image-generation__actions">
        {item.canCancel && (
          <Button onClick={() => props.onCancel(item.id)} disabled={busy}>
            取り消す
          </Button>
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

function content(props: ImageGenerationListViewProps) {
  if (props.status?.kind === 'loading') {
    return <LoadingText />;
  }
  if (props.status?.kind === 'error') {
    return (
      <ReloadableError
        className="image-generations__error"
        message={props.status.message}
        onReload={props.onReload}
      />
    );
  }
  if (props.items.length === 0) {
    return <p className="image-generations__empty">{props.emptyMessage}</p>;
  }
  return (
    <ul className="image-generations__list">
      {props.items.map((item) => (
        <GenerationItemView
          key={item.id}
          item={item}
          busy={props.busyId === item.id}
          props={props}
        />
      ))}
    </ul>
  );
}

// 画像生成の生成の一覧の表示（14_screen_image.md の「3.」の「生成の一覧」）
export default function ImageGenerationListView(props: ImageGenerationListViewProps) {
  return (
    <section className="image-generations" aria-label="生成の一覧">
      <h2 className="image-generations__title">生成の一覧</h2>
      {props.message && <Message kind="error">{props.message}</Message>}
      {content(props)}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
