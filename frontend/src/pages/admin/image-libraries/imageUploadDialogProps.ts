// 画像の追加のダイアログに渡す値（16_screen_image_search.md の「3.」の「画像の追加」）。
// 送る処理・中止・結果の集計は services/admin/imageUpload.ts

/** 画像の追加のダイアログに渡す値 */
export type ImageUploadDialogProps = {
  libraryId: number;
  /** 閉じる（送っている間は呼ばない） */
  onClose: () => void;
  /** 画像を登録できたときに呼ぶ（画像の一覧とライブラリの情報を取り直す）。登録中は間引いて呼ぶ（最初の 1 枚ですぐ、そのあとは 3 秒に 1 回まで、送り終えたときにもう 1 回） */
  onUploaded: () => void;
  /** 失敗も中止もなく送り終えたときに呼ぶ（ダイアログを閉じる） */
  onFinished: (succeeded: number) => void;
};
