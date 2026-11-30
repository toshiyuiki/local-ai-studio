// 状態の文字の色（03_ui_policy.md の「4.」の「色」の注）。
// 文字はそのまま出し、色を足すだけにする（色だけで状態を示さない）。色を付けるのは View の StatusText

/** 状態の文字の色の種類（処理中・完了・エラー） */
export type StatusTone = 'warning' | 'success' | 'danger';
