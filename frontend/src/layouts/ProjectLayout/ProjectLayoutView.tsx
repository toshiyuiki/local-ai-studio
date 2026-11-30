import type { ReactNode } from 'react';
import { Link } from 'react-router';
import Sidebar, { type SidebarItem } from '../../components/Sidebar';
import LoadingText from '../../components/ui/LoadingText';
import ReloadableError from '../../components/ui/ReloadableError';
import LayoutBodyView from '../LayoutBodyView';

/** プロジェクトの取得の状態（読み込めたときは null で、中身を表示する） */
export type ProjectLayoutStatus =
  { kind: 'loading' } | { kind: 'notFound' } | { kind: 'error'; message: string };

export type ProjectLayoutViewProps = {
  /** 左のメニューの項目（有効な機能・画像ライブラリ・管理者の「管理画面」） */
  sidebarItems: readonly SidebarItem[];
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: ProjectLayoutStatus | null;
  onReload: () => void;
  /** 右のカラム「会話の履歴」に出す会話の一覧（チャット・RAG の画面だけ。なければ右のカラムを出さない） */
  conversationList?: ReactNode;
  /** 読み込めたときに表示する中身（機能の画面） */
  children?: ReactNode;
};

/** 取得中・エラーのときの表示 */
function StatusContent({
  status,
  onReload,
}: {
  status: ProjectLayoutStatus;
  onReload: () => void;
}) {
  switch (status.kind) {
    case 'loading':
      return <LoadingText />;
    case 'notFound':
      return (
        <section>
          <h1>プロジェクトが見つかりません</h1>
          <p>
            <Link to="/">トップへ戻る</Link>
          </p>
        </section>
      );
    case 'error':
      return <ReloadableError message={status.message} onReload={onReload} />;
  }
}

// /projects/:projectId の土台の表示：機能のメニュー（左のサイドバー）、メイン、会話の履歴（右のカラム）
export default function ProjectLayoutView(props: ProjectLayoutViewProps) {
  return (
    <LayoutBodyView
      sidebar={<Sidebar label="機能メニュー" items={props.sidebarItems} />}
      aside={
        props.conversationList ? { label: '会話の履歴', content: props.conversationList } : null
      }
    >
      {props.status ? (
        <StatusContent status={props.status} onReload={props.onReload} />
      ) : (
        props.children
      )}
    </LayoutBodyView>
  );
}
