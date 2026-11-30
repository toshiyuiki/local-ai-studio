import { countChars } from '../../../services/text/charCount';

// 文書の追加で、選んだファイルを送る前に確かめる Model（13_screen_rag.md の「2.」の「文書の追加」）。
// React に依存しない。サーバーも拡張子・文字数・空を確かめる（22_api_rag.md の「3.」）。
// UTF-8 かどうかは、JSON の文字列になると分からないため、画面だけで確かめる

/** 登録できるファイルの大きさの上限（1MB。画面だけの上限） */
export const DOCUMENT_MAX_BYTES = 1024 * 1024;

/** 登録できる文書の文字数の上限（API の上限と同じ） */
export const DOCUMENT_MAX_CHARS = 300_000;

/** 登録できるファイル名の文字数の上限（API の上限と同じ） */
export const DOCUMENT_NAME_MAX_CHARS = 200;

/** 登録できるファイルの拡張子（大文字・小文字は区別しない。API と同じ） */
const DOCUMENT_EXTENSIONS = ['.txt', '.md'] as const;

/** 確認に通らなかったときの文言 */
export const DOCUMENT_FILE_MESSAGES = {
  extension: '.txt と .md のファイルだけ登録できます',
  size: '1MB 以下のファイルにしてください',
  encoding: 'UTF-8 のテキストとして読めません',
  tooLong: '300,000 文字以内にしてください',
  empty: '中身が空です',
  nameTooLong: 'ファイル名は 200 文字以内にしてください',
  nul: 'NUL 文字を含むファイルは登録できません',
  // ファイルを読み込めなかったとき（選んだあとに消された、など。仕様にない場面のため画面で決めた文言）
  read: 'ファイルを読み込めませんでした',
} as const;

/** 確認の結果（通れば、送る名前と本文） */
export type DocumentFileCheck =
  { ok: true; name: string; content: string } | { ok: false; reason: string };

/** 1. 名前の末尾が .txt・.md で、200 文字以内か（違えば文言、通れば null） */
export function checkDocumentExtension(name: string): string | null {
  const lower = name.toLowerCase();
  if (!DOCUMENT_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    return DOCUMENT_FILE_MESSAGES.extension;
  }
  if (countChars(name) > DOCUMENT_NAME_MAX_CHARS) return DOCUMENT_FILE_MESSAGES.nameTooLong;
  return null;
}

/** 2. 大きさ（バイト）が 1MB 以下か（違えば文言、通れば null） */
export function checkDocumentSize(bytes: number): string | null {
  return bytes <= DOCUMENT_MAX_BYTES ? null : DOCUMENT_FILE_MESSAGES.size;
}

/**
 * 3. UTF-8 のテキストとして読む。先頭の BOM は除く（TextDecoder の既定の動き）。
 * 読めなければ null
 */
export function decodeUtf8(bytes: ArrayBuffer | Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** 4. 300,000 文字以下で、空白・改行だけでないか（違えば文言、通れば null） */
export function checkDocumentContent(content: string): string | null {
  if (countChars(content) > DOCUMENT_MAX_CHARS) return DOCUMENT_FILE_MESSAGES.tooLong;
  if (content.trim() === '') return DOCUMENT_FILE_MESSAGES.empty;
  // NUL 文字は API で 422 になる（PostgreSQL に保存できないため）
  if (content.includes('\u0000')) return DOCUMENT_FILE_MESSAGES.nul;
  return null;
}

/**
 * 選んだファイルを、拡張子・大きさ・UTF-8・文字数と空の順に確かめ、送る名前と本文を返す。
 * 違うところがあれば、その時点で理由を返す（大きすぎるファイルは読まない）。
 * 名前は、選んだファイルの名前をそのまま使う
 */
export async function readDocumentFile(file: File): Promise<DocumentFileCheck> {
  const extensionError = checkDocumentExtension(file.name);
  if (extensionError) return { ok: false, reason: extensionError };
  const sizeError = checkDocumentSize(file.size);
  if (sizeError) return { ok: false, reason: sizeError };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, reason: DOCUMENT_FILE_MESSAGES.read };
  }
  const content = decodeUtf8(bytes);
  if (content === null) return { ok: false, reason: DOCUMENT_FILE_MESSAGES.encoding };
  const contentError = checkDocumentContent(content);
  if (contentError) return { ok: false, reason: contentError };
  return { ok: true, name: file.name, content };
}
