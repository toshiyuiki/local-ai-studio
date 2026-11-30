// 画像のファイルを送る前の確認と、base64 への変換（16_screen_image_search.md の「5.」）。
// 画像ライブラリの管理（画像の追加）と画像検索で共通に使う。React に依存しない。
// サーバーも形式（中身の先頭のバイト列）と大きさを確かめる（25_api_image_search.md の「3.」）

/** 送れる画像の大きさの上限（10MB。API の上限と同じ） */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** 送れる画像の拡張子（大文字・小文字は区別しない。API と同じ） */
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

/** ファイルを選ぶ欄の accept の値 */
export const IMAGE_FILE_ACCEPT = IMAGE_EXTENSIONS.join(',');

/** 確認に通らなかった理由（文言は画面ごとに決める） */
export type ImageFileProblem = 'extension' | 'size';

/** 名前の末尾が JPEG・PNG・WebP の拡張子か */
export function hasImageExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** 拡張子ごとの形式（MIME タイプ） */
const IMAGE_MIME_TYPES: Record<(typeof IMAGE_EXTENSIONS)[number], string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** 名前の拡張子から形式（MIME タイプ）を決める。JPEG・PNG・WebP の拡張子でなければ null */
export function imageMimeTypeFromName(name: string): string | null {
  const lower = name.toLowerCase();
  const extension = IMAGE_EXTENSIONS.find((ext) => lower.endsWith(ext));
  return extension ? IMAGE_MIME_TYPES[extension] : null;
}

/**
 * 拡張子・大きさの順に確かめる。通れば null
 * （大きさが 0 のファイルも、サーバーが 400 を返すため、ここでは止めない）
 */
export function checkImageFile(file: { name: string; size: number }): ImageFileProblem | null {
  if (!hasImageExtension(file.name)) return 'extension';
  if (file.size > IMAGE_MAX_BYTES) return 'size';
  return null;
}

/** ファイルを読み込めなかったときのエラー */
export class FileReadError extends Error {
  constructor() {
    super('ファイルを読み込めませんでした');
    this.name = 'FileReadError';
  }
}

/**
 * ファイルを base64 の文字列にする（FileReader の data URL から、先頭の `data:...;base64,` を取り除く）。
 * 読み込めなければ FileReadError で失敗する
 */
export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new FileReadError());
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new FileReadError());
    reader.readAsDataURL(file);
  });
}
