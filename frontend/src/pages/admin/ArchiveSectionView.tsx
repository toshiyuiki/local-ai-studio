import Button from '../../components/ui/Button';
import OptionalMessage from '../../components/ui/OptionalMessage';
import type { FormMessage } from './formMessage';

/** アーカイブの区画（プロジェクト・ナレッジ・画像ライブラリの詳細で共通） */
export type ArchiveSectionProps = {
  archived: boolean;
  busy: boolean;
  message: FormMessage | null;
  onArchive: () => void;
  onUnarchive: () => void;
};

export type ArchiveSectionViewProps = ArchiveSectionProps & {
  /** 見出しの id（区画の読み上げ名に使う。画面ごとに変える） */
  headingId: string;
};

// 管理画面の詳細の「アーカイブ」の区画の表示。アーカイブ済みなら「アーカイブを解除する」、
// そうでなければ「アーカイブする」（削除のボタンの見た目）を出す
export default function ArchiveSectionView(props: ArchiveSectionViewProps) {
  return (
    <section className="admin-section" aria-labelledby={props.headingId}>
      <h2 id={props.headingId}>アーカイブ</h2>
      <OptionalMessage message={props.message} />
      {props.archived ? (
        <Button onClick={props.onUnarchive} disabled={props.busy}>
          アーカイブを解除する
        </Button>
      ) : (
        <Button variant="danger" onClick={props.onArchive} disabled={props.busy}>
          アーカイブする
        </Button>
      )}
    </section>
  );
}
