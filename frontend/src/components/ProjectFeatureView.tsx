export type ProjectFeatureViewProps = {
  /** 見出し（機能の名前など） */
  title: string;
  /** 本文（「この機能はこのプロジェクトでは使えません」など） */
  message: string;
};

// 機能の画面の見出しと本文だけの表示（表示だけ。View のみ）。
// プロジェクトの機能の画面（有効な機能がないとき、各機能が無効なとき）で使う
export default function ProjectFeatureView({ title, message }: ProjectFeatureViewProps) {
  return (
    <section>
      <h1>{title}</h1>
      <p>{message}</p>
    </section>
  );
}
