import type { ReactNode } from 'react';
import Button from '../ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../ui/ConfirmDialog';
import LoadingText from '../ui/LoadingText';
import Message from '../ui/Message';
import ReloadableError from '../ui/ReloadableError';
import StatusText from '../ui/StatusText';
import type { StatusTone } from '../../services/text/statusTone';

// 画像生成・効果音・ボイスの「生成の一覧」で共通の表示（06_frontend_architecture.md の「11.」の②。
// 14_screen_image.md・19_screen_sound.md・1A_screen_voice.md の「3.」の「生成の一覧」）。
// 1 件の中身（画像・音）とクラス名の前置きは、各画面の View が渡す

/** 一覧の取得の状態（読み込めたときは null） */
export type GenerationListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

/** 一覧の1件のうち、共通の表示に使う値 */
export type GenerationListItemBase = {
  id: number;
  /** 生成の状態（1 件のクラス名の修飾に使う） */
  status: string;
  /** 状態の表示（「待ち（前に2件）」「生成中（38秒）」「完了」など） */
  statusText: string;
  /** 状態の文字の色 */
  statusTone: StatusTone | null;
  /** 作った日時 */
  createdAt: string;
  /** 「取り消す」を出すか（待ち・生成中） */
  canCancel: boolean;
  /** 「同じ設定で入力」「削除」を出すか（完了・失敗・取り消した） */
  canReuse: boolean;
};

/** 各画面の Presenter が渡す値 */
export type GenerationListViewProps<Item extends GenerationListItemBase> = {
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: GenerationListStatus | null;
  /** 生成（新しい順） */
  items: readonly Item[];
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

/** 各画面の View が渡す、画面ごとの表示 */
export type GenerationListSlots<Item extends GenerationListItemBase> = {
  /** クラス名の前置き（`image` なら image-generations・image-generation__status など） */
  classPrefix: 'image' | 'sound' | 'voice';
  /** 日時の後ろに足すもの（ボイスの音の長さ） */
  renderDateSuffix?: (item: Item) => ReactNode;
  /** 1 件の本文（画像の並び・説明・設定の要約・音） */
  renderBody: (item: Item) => ReactNode;
  /** 「取り消す」の後ろに足すボタン（音のダウンロード） */
  renderExtraActions?: (item: Item) => ReactNode;
};

function GenerationItemView<Item extends GenerationListItemBase>({
  item,
  busy,
  props,
}: {
  item: Item;
  busy: boolean;
  props: GenerationListViewProps<Item> & GenerationListSlots<Item>;
}) {
  const block = `${props.classPrefix}-generation`;
  return (
    <li className={`${block} ${block}--${item.status}`}>
      <div className={`${block}__header`}>
        <StatusText tone={item.statusTone} className={`${block}__status`}>
          {item.statusText}
        </StatusText>
        <span className={`${block}__date`}>
          {item.createdAt}
          {props.renderDateSuffix?.(item)}
        </span>
      </div>
      {props.renderBody(item)}
      <div className={`${block}__actions`}>
        {item.canCancel && (
          <Button onClick={() => props.onCancel(item.id)} disabled={busy}>
            取り消す
          </Button>
        )}
        {props.renderExtraActions?.(item)}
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

function content<Item extends GenerationListItemBase>(
  props: GenerationListViewProps<Item> & GenerationListSlots<Item>,
) {
  const list = `${props.classPrefix}-generations`;
  if (props.status?.kind === 'loading') {
    return <LoadingText />;
  }
  if (props.status?.kind === 'error') {
    return (
      <ReloadableError
        className={`${list}__error`}
        message={props.status.message}
        onReload={props.onReload}
      />
    );
  }
  if (props.items.length === 0) {
    return <p className={`${list}__empty`}>{props.emptyMessage}</p>;
  }
  return (
    <ul className={`${list}__list`}>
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

// 生成の一覧の表示（区画・一覧の上のエラー・読み込み中・エラー・空・リスト・削除の確認）
export default function GenerationListView<Item extends GenerationListItemBase>(
  props: GenerationListViewProps<Item> & GenerationListSlots<Item>,
) {
  const list = `${props.classPrefix}-generations`;
  return (
    <section className={list} aria-label="生成の一覧">
      <h2 className={`${list}__title`}>生成の一覧</h2>
      {props.message && <Message kind="error">{props.message}</Message>}
      {content(props)}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
