import { Link } from 'react-router';
import LoadingText from '../../components/ui/LoadingText';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import type { LoadStatus } from './loadStatus';

export type LoadStatusViewProps = {
  status: LoadStatus;
  onReload: () => void;
  /** 404 のときの表示（文言と、戻る先のリンク） */
  notFound?: { message: string; linkTo: string; linkLabel: string };
};

// 管理画面の一覧・詳細の、取得中・エラー・見つからないときの表示
export default function LoadStatusView({ status, onReload, notFound }: LoadStatusViewProps) {
  if (status.kind === 'loading') {
    return <LoadingText />;
  }
  if (status.kind === 'notFound' && notFound) {
    return (
      <div>
        <Message kind="error">{notFound.message}</Message>
        <p>
          <Link to={notFound.linkTo}>{notFound.linkLabel}</Link>
        </p>
      </div>
    );
  }
  return (
    <ReloadableError
      message={status.kind === 'error' ? status.message : '読み込めませんでした'}
      onReload={onReload}
    />
  );
}
