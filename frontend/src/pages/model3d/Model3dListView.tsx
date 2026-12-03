import { Link } from 'react-router';
import Icon from '../../components/ui/Icon';
import LoadingText from '../../components/ui/LoadingText';
import ReloadableError from '../../components/ui/ReloadableError';
import { classNames } from '../../components/ui/classNames';

/** 一覧の 1 件（カード） */
export type Model3dCard = {
  id: number;
  /** 名前（空なら「（名前なし）」） */
  title: string;
  /** 作った日時（「2026-12-03 19:00」） */
  createdAt: string;
  /** プレビューの縮小のアドレス */
  previewUrl: string;
  /** 詳細を開くアドレス */
  to: string;
  /** 詳細を開いているか */
  selected: boolean;
  /** 部品が分かれているか（小さな警告の印を付ける） */
  hasWarning: boolean;
};

/** 一覧の取得の状態（読み込めたときは null） */
export type Model3dListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

export type Model3dListViewProps = {
  status: Model3dListStatus | null;
  /** 3D モデル（新しい順） */
  items: readonly Model3dCard[];
  /** ないときの文言 */
  emptyMessage: string;
  onReload: () => void;
};

function content(props: Model3dListViewProps) {
  if (props.status?.kind === 'loading') return <LoadingText />;
  if (props.status?.kind === 'error') {
    return <ReloadableError message={props.status.message} onReload={props.onReload} />;
  }
  if (props.items.length === 0) {
    return <p className="model3d-list__empty">{props.emptyMessage}</p>;
  }
  return (
    <ul className="model3d-list__items">
      {props.items.map((item) => (
        <li key={item.id}>
          <Link
            to={item.to}
            className={classNames('model3d-card', item.selected && 'model3d-card--selected')}
            aria-current={item.selected ? 'true' : undefined}
          >
            <img className="model3d-card__preview" src={item.previewUrl} alt="" loading="lazy" />
            <span className="model3d-card__title">
              {item.hasWarning && (
                <span className="model3d-card__warning" title="部品が分かれています">
                  <Icon name="warning" />
                  <span className="visually-hidden">部品が分かれています</span>
                </span>
              )}
              {item.title}
            </span>
            <span className="model3d-card__date">{item.createdAt}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// 自分の 3D モデルの一覧の表示（18_screen_model3d.md の「3.」の「一覧の区画」）
export default function Model3dListView(props: Model3dListViewProps) {
  return (
    <section className="model3d-list" aria-label="自分の 3D モデル">
      <h2 className="model3d-list__title">自分の 3D モデル</h2>
      {content(props)}
    </section>
  );
}
