import { Link, NavLink } from 'react-router';
import Icon from '../ui/Icon';
import LoadingText from '../ui/LoadingText';
import ReloadableError from '../ui/ReloadableError';

/** 会話の一覧の1件 */
export type ConversationListItem = {
  id: number;
  /** リンク先（/projects/{id}/chat/{会話の ID}、/projects/{id}/rag/{会話の ID}） */
  to: string;
  /** 会話の名前（タイトルがなければ「新しい会話」） */
  label: string;
  /** 名前の下に小さく出す文言（RAG の会話のナレッジの名前。なければ null か省略） */
  description?: string | null;
  /** 名前の下に小さく出す日時（「14:02」「11/26 17:15」など。見た目だけで読み上げない） */
  time: string;
};

/** 会話の一覧の取得の状態（読み込めたときは null） */
export type ConversationListStatus = { kind: 'loading' } | { kind: 'error'; message: string };

/** 日付で分けたまとまり（17_screen_layout.md の「4.」の「日付で分ける」） */
export type ConversationListGroup = {
  /** 見出し（「今日」「昨日」「今週」「今月」「2026年10月」など） */
  label: string;
  items: readonly ConversationListItem[];
};

export type ConversationListViewProps = {
  /** 「新しい会話」のリンク先（/projects/{id}/chat、/projects/{id}/rag） */
  newConversationPath: string;
  /** 取得中・エラーの表示（読み込めたときは null） */
  status: ConversationListStatus | null;
  /** 自分の会話を日付で分けたもの（updated_at の新しい順。会話のない見出しは含めない） */
  groups: readonly ConversationListGroup[];
  onReload: () => void;
};

function content(props: ConversationListViewProps) {
  if (props.status?.kind === 'loading') {
    return <LoadingText />;
  }
  if (props.status?.kind === 'error') {
    return (
      <ReloadableError
        className="conversation-list__error"
        message={props.status.message}
        onReload={props.onReload}
      />
    );
  }
  if (props.groups.length === 0) {
    return <p className="conversation-list__empty">会話はまだありません</p>;
  }
  // 見出しごとにリストを分ける（見出しは「会話の履歴」の h2 の下の h3）
  return props.groups.map((group) => (
    <div key={group.label} className="conversation-list__group">
      <h3 className="conversation-list__group-heading">{group.label}</h3>
      <ul className="conversation-list__list">
        {group.items.map((item) => (
          <li key={item.id}>
            <ConversationLink item={item} />
          </li>
        ))}
      </ul>
    </div>
  ));
}

/** 会話の1件のリンク（名前と、その下に RAG のナレッジの名前・日時） */
function ConversationLink({ item }: { item: ConversationListItem }) {
  return (
    <NavLink
      to={item.to}
      end
      className={({ isActive }) =>
        isActive
          ? 'conversation-list__link conversation-list__link--active'
          : 'conversation-list__link'
      }
    >
      <span className="conversation-list__label">{item.label}</span>
      {/* 読み上げで名前とつながらないよう、間に空白を入れる */}{' '}
      <span className="conversation-list__meta">
        {item.description && (
          <span className="conversation-list__description">{item.description}</span>
        )}
        {/* 日時は見た目だけ（日付は見出しで分かる。読み上げ名を名前とナレッジだけにするため） */}
        <span className="conversation-list__time" aria-hidden="true">
          {item.description && item.time ? ` ・ ${item.time}` : item.time}
        </span>
      </span>
    </NavLink>
  );
}

// 会話の一覧の表示（チャット・RAG の画面のときだけ、右のカラム「会話の履歴」に出す。17_screen_layout.md の「4.」）。
// 「新しい会話」（add のアイコン）、見出し「会話の履歴」、一覧の順に並べる。開いている会話には印を付ける（aria-current="page"）
export default function ConversationListView(props: ConversationListViewProps) {
  return (
    <section className="conversation-list" aria-label="会話の一覧">
      {/* 名前のない会話（一覧では「新しい会話」）と読み上げで区別するため、読み上げ名を「新しい会話を始める」にする */}
      <Link
        to={props.newConversationPath}
        className="button button--primary conversation-list__new"
        aria-label="新しい会話を始める"
      >
        <Icon name="add" />
        新しい会話
      </Link>
      <h2 className="conversation-list__heading">会話の履歴</h2>
      {content(props)}
    </section>
  );
}
