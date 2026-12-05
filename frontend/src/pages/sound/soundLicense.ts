// 効果音の画面のライセンスの説明（19_screen_sound.md の「3.」の「ライセンスの説明」、00_overview.md の Q7）。
// 画面の一番下に、小さい文字で常に出す

/** ライセンスの説明の表示 */
export type SoundLicenseNotice = {
  /** 1 行目（「効果音は Stable Audio Open 1.0 で作っています。Powered by Stability AI」） */
  credit: string;
  /** 2 行目の、リンクの前の文 */
  licenseBefore: string;
  /** リンクの文字（「Stability AI Community License」） */
  licenseLinkText: string;
  /** ライセンスの本文のアドレス（新しいタブで開く） */
  licenseUrl: string;
  /** 2 行目の、リンクの後ろの文 */
  licenseAfter: string;
};

/**
 * ライセンスの本文のアドレス（モデルを取得する所と同じ。
 * 元の stabilityai/stable-audio-open-1.0 は利用の同意をしないと見られない）
 */
export const SOUND_LICENSE_URL =
  'https://huggingface.co/Comfy-Org/stable-audio-open-1.0/blob/main/LICENSE.md';

/** ライセンスの説明の文言 */
export const SOUND_LICENSE_NOTICE: SoundLicenseNotice = {
  credit: '効果音は Stable Audio Open 1.0 で作っています。Powered by Stability AI',
  licenseBefore: 'This Stability AI Model is licensed under the ',
  licenseLinkText: 'Stability AI Community License',
  licenseUrl: SOUND_LICENSE_URL,
  licenseAfter: ', Copyright © Stability AI Ltd. All Rights Reserved.',
};
