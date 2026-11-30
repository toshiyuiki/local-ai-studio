import { Link } from 'react-router';
import Message from '../../components/ui/Message';

export type ProjectSelectViewProps = {
  /** 管理者か（管理画面へのリンクを出す） */
  isAdmin: boolean;
};

// 参加しているプロジェクトが1つもないときの表示（`/`）
export default function ProjectSelectView({ isAdmin }: ProjectSelectViewProps) {
  return (
    <section>
      <Message kind="info">
        参加しているプロジェクトがありません。管理者にプロジェクトへの追加を依頼してください
      </Message>
      {isAdmin && (
        <p>
          <Link to="/admin/projects">プロジェクトの管理へ</Link>
        </p>
      )}
    </section>
  );
}
