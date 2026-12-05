// ボイスの画面のライセンスの説明（1A_screen_voice.md の「3.」の「ライセンスの説明」、00_overview.md の Q7）。
// 画面の一番下に、小さい文字で常に出す。リンクは新しいタブで開く

/** 説明の文の一部（url があればリンクにする） */
export type LicenseSegment = { text: string; url?: string };

/** Style-Bert-VITS2 のソース */
export const STYLE_BERT_VITS2_URL = 'https://github.com/litagin02/Style-Bert-VITS2';
/** BERT のモデルのページ */
export const BERT_MODEL_URL = 'https://huggingface.co/ku-nlp/deberta-v2-large-japanese-char-wwm';
/** 声のモデル jvnv のページ */
export const JVNV_MODEL_URL = 'https://huggingface.co/litagin/style_bert_vits2_jvnv';
/** ライセンスの本文 */
export const AGPL_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';
export const CC_BY_SA_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

/** ライセンスの説明の文 */
export const VOICE_LICENSE_NOTICE: readonly LicenseSegment[] = [
  { text: '声は ' },
  { text: 'Style-Bert-VITS2', url: STYLE_BERT_VITS2_URL },
  { text: '（' },
  { text: 'AGPL-3.0', url: AGPL_URL },
  { text: '）で作っています。BERT（' },
  { text: 'ku-nlp/deberta-v2-large-japanese-char-wwm', url: BERT_MODEL_URL },
  { text: '）と、声のモデル ' },
  { text: 'jvnv-F1-jp・jvnv-M1-jp', url: JVNV_MODEL_URL },
  { text: '（JVNV コーパスで学習したもの）は ' },
  { text: 'CC BY-SA 4.0', url: CC_BY_SA_URL },
  {
    text: ' です。ほかの声のモデルを置いたときは、そのモデルのライセンスに従ってください。作った声を使うときも、声のモデルのライセンスに従ってください。',
  },
];
