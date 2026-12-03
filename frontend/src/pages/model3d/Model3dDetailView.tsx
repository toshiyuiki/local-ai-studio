import Model3dViewer from '../../components/model3d-viewer/Model3dViewer';
import Button from '../../components/ui/Button';
import ConfirmDialog, { type ConfirmDialogProps } from '../../components/ui/ConfirmDialog';
import Form from '../../components/ui/Form';
import Icon from '../../components/ui/Icon';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import SaveButton from '../../components/ui/SaveButton';
import TextField from '../../components/ui/TextField';

/** ダウンロードのリンク */
export type Model3dDownload = {
  /** 「GLB をダウンロード」など */
  label: string;
  href: string;
  /** 保存するファイル名（<a download>） */
  fileName: string;
};

/** 詳細に出す 3D モデル */
export type Model3dDetailItem = {
  /** 名前（空なら「（名前なし）」） */
  title: string;
  /** GLB のアドレス（3D 表示） */
  glbUrl: string;
  /** 3D 表示の読み上げ名 */
  viewerLabel: string;
  /** プレビュー（4 方向）の PNG のアドレス */
  previewUrl: string;
  /** プレビューの代わりの文字（「（名前）のプレビュー」） */
  previewAlt: string;
  /** 数値（「11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms」） */
  stats: string;
  /** 作った日時 */
  createdAt: string;
  /** 部品の数の知らせ（なければ null） */
  componentsWarning: string | null;
  /** Forma の注意（英文のまま） */
  warnings: readonly string[];
  downloads: readonly Model3dDownload[];
  /** 台本 */
  script: string;
};

/** 名前の変更の入力（変えていないときは null） */
export type Model3dRename = {
  value: string;
  /** 入力欄の近くに出すエラー（なければ null） */
  error: string | null;
  saving: boolean;
};

/** 詳細の取得の状態（読み込めたときは null） */
export type Model3dDetailStatus =
  { kind: 'loading' } | { kind: 'notFound'; message: string } | { kind: 'error'; message: string };

export type Model3dDetailViewProps = {
  status: Model3dDetailStatus | null;
  /** 読み込めた 3D モデル（読み込めていなければ null） */
  item: Model3dDetailItem | null;
  rename: Model3dRename | null;
  /** 名前の変更・削除のエラー（なければ null） */
  message: string | null;
  /** 削除・置き換えの確認のダイアログ（出さないときは null） */
  confirm: ConfirmDialogProps | null;
  /** 削除を送っている間か */
  deleting: boolean;
  onReload: () => void;
  onRenameStart: () => void;
  onRenameChange: (value: string) => void;
  onRenameSave: () => void;
  onRenameCancel: () => void;
  onCopyToForm: () => void;
  onDelete: () => void;
};

function TitleView({ props, item }: { props: Model3dDetailViewProps; item: Model3dDetailItem }) {
  const { rename } = props;
  if (rename) {
    return (
      <Form className="model3d-detail__rename" onSubmit={props.onRenameSave}>
        <TextField
          label="3D モデルの名前"
          name="title"
          value={rename.value}
          error={rename.error}
          autoFocus
          onChange={(e) => props.onRenameChange(e.target.value)}
        />
        <div className="model3d-detail__rename-actions">
          <Button variant="ghost" onClick={props.onRenameCancel} disabled={rename.saving}>
            キャンセル
          </Button>
          <SaveButton saving={rename.saving} disabled={rename.saving} />
        </div>
      </Form>
    );
  }
  return (
    <div className="model3d-detail__title-row">
      <h2 className="model3d-detail__title">{item.title}</h2>
      <Button variant="ghost" icon="edit" onClick={props.onRenameStart}>
        名前を変える
      </Button>
    </div>
  );
}

function ItemView({ props, item }: { props: Model3dDetailViewProps; item: Model3dDetailItem }) {
  return (
    <>
      <div className="model3d-detail__views">
        <Model3dViewer glbUrl={item.glbUrl} label={item.viewerLabel} />
        <a
          className="model3d-detail__preview-link"
          href={item.previewUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <img className="model3d-detail__preview" src={item.previewUrl} alt={item.previewAlt} />
        </a>
      </div>
      <TitleView props={props} item={item} />
      {props.message && <Message kind="error">{props.message}</Message>}
      <p className="model3d-detail__stats">{item.stats}</p>
      <p className="model3d-detail__date">作った日時 {item.createdAt}</p>
      {item.componentsWarning && (
        <p className="model3d-detail__warning">
          <Icon name="warning" className="model3d-detail__warning-icon" />
          <span>{item.componentsWarning}</span>
        </p>
      )}
      {item.warnings.length > 0 && (
        <div className="model3d-detail__forma-warnings">
          <p className="model3d-detail__forma-warnings-title">Forma の注意</p>
          <ul>
            {item.warnings.map((warning, index) => (
              <li key={index} lang="en">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="model3d-detail__actions">
        {item.downloads.map((download) => (
          <a
            key={download.fileName}
            className="button"
            href={download.href}
            download={download.fileName}
          >
            <Icon name="download" />
            {download.label}
          </a>
        ))}
      </div>
      <div className="model3d-detail__actions">
        <Button onClick={props.onCopyToForm}>台本を入力欄に写す</Button>
        <Button variant="danger" icon="delete" onClick={props.onDelete} disabled={props.deleting}>
          削除
        </Button>
      </div>
      <details className="model3d-detail__script">
        <summary>台本を見る</summary>
        <pre>
          <code>{item.script}</code>
        </pre>
      </details>
    </>
  );
}

function content(props: Model3dDetailViewProps) {
  if (props.status?.kind === 'loading') return <LoadingText />;
  if (props.status?.kind === 'notFound')
    return <Message kind="error">{props.status.message}</Message>;
  if (props.status?.kind === 'error') {
    return <ReloadableError message={props.status.message} onReload={props.onReload} />;
  }
  return props.item ? <ItemView props={props} item={props.item} /> : null;
}

// 選んだ 3D モデルの詳細の表示（18_screen_model3d.md の「3.」の「詳細の区画」）
export default function Model3dDetailView(props: Model3dDetailViewProps) {
  return (
    <section className="model3d-detail" aria-label="3D モデルの詳細">
      {content(props)}
      {props.confirm && <ConfirmDialog {...props.confirm} />}
    </section>
  );
}
