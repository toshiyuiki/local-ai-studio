import Model3dDetailView, { type Model3dDetailViewProps } from './Model3dDetailView';
import Model3dListView, { type Model3dListViewProps } from './Model3dListView';
import Model3dScriptFormView, { type Model3dScriptFormViewProps } from './Model3dScriptFormView';

export type Model3dViewProps = {
  /** 見出し（「3D モデル」） */
  title: string;
  form: Model3dScriptFormViewProps;
  /** 詳細（3D モデルを選んでいないときは null） */
  detail: Model3dDetailViewProps | null;
  list: Model3dListViewProps;
};

// 3D モデルの画面の表示（18_screen_model3d.md の「3.」）。上から台本の区画、詳細（選んでいるとき）、自分の 3D モデルの一覧
export default function Model3dView(props: Model3dViewProps) {
  return (
    <div className="feature-page">
      <h1>{props.title}</h1>
      <Model3dScriptFormView {...props.form} />
      {props.detail && <Model3dDetailView {...props.detail} />}
      <Model3dListView {...props.list} />
    </div>
  );
}
