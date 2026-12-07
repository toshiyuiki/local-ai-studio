/** フッターのコピーライト（17_screen_layout.md の「12.」。年・個人の名前は入れない） */
export const COPYRIGHT_TEXT = '© Local AI Studio';

// フッター：すべての画面（ヘッダーのある画面とログイン画面）の下に出す。
// main の外に置くので、読み上げでは「コンテンツ情報」（contentinfo）のランドマークになる
export default function Footer() {
  return (
    <footer className="app-footer">
      <small>{COPYRIGHT_TEXT}</small>
    </footer>
  );
}
