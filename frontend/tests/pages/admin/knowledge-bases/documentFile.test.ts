import { describe, expect, it } from 'vitest';
import {
  checkDocumentContent,
  checkDocumentExtension,
  checkDocumentSize,
  decodeUtf8,
  DOCUMENT_MAX_BYTES,
  readDocumentFile,
} from '../../../../src/pages/admin/knowledge-bases/documentFile';

/** 指定した中身のファイルを作る */
function file(name: string, parts: BlobPart[]): File {
  return new File(parts, name, { type: 'text/plain' });
}

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);
/** UTF-8 として正しくないバイト列（0xff は UTF-8 に現れない） */
const INVALID_UTF8 = new Uint8Array([0x61, 0xff, 0x62]);

describe('documentFile', () => {
  describe('checkDocumentExtension', () => {
    it('末尾が .txt・.md なら通す（大文字・小文字は区別しない）', () => {
      expect(checkDocumentExtension('a.txt')).toBeNull();
      expect(checkDocumentExtension('就業規則.md')).toBeNull();
      expect(checkDocumentExtension('README.MD')).toBeNull();
      expect(checkDocumentExtension('memo.Txt')).toBeNull();
    });

    it('ほかの拡張子・拡張子なしは通さない', () => {
      const message = '.txt と .md のファイルだけ登録できます';
      expect(checkDocumentExtension('a.pdf')).toBe(message);
      expect(checkDocumentExtension('a.md.pdf')).toBe(message);
      expect(checkDocumentExtension('md')).toBe(message);
      expect(checkDocumentExtension('a.markdown')).toBe(message);
    });

    it('ファイル名は 200 文字まで（コードポイントで数える）', () => {
      expect(checkDocumentExtension(`${'あ'.repeat(197)}.md`)).toBeNull();
      expect(checkDocumentExtension(`${'あ'.repeat(198)}.md`)).toBe(
        'ファイル名は 200 文字以内にしてください',
      );
    });
  });

  describe('checkDocumentSize', () => {
    it('1MB（1,048,576 バイト）以下なら通す', () => {
      expect(checkDocumentSize(0)).toBeNull();
      expect(checkDocumentSize(DOCUMENT_MAX_BYTES)).toBeNull();
      expect(checkDocumentSize(DOCUMENT_MAX_BYTES + 1)).toBe('1MB 以下のファイルにしてください');
    });
  });

  describe('decodeUtf8', () => {
    it('UTF-8 として読み、先頭の BOM は除く', () => {
      const bytes = new TextEncoder().encode('こんにちは');
      expect(decodeUtf8(bytes)).toBe('こんにちは');
      expect(decodeUtf8(new Uint8Array([...UTF8_BOM, ...bytes]))).toBe('こんにちは');
    });

    it('UTF-8 として読めなければ null', () => {
      expect(decodeUtf8(INVALID_UTF8)).toBeNull();
      // Shift_JIS の「あ」（0x82 0xa0）
      expect(decodeUtf8(new Uint8Array([0x82, 0xa0]))).toBeNull();
    });
  });

  describe('checkDocumentContent', () => {
    it('300,000 文字までは通し、超えたら通さない（サロゲートペアは1文字）', () => {
      expect(checkDocumentContent('a'.repeat(300_000))).toBeNull();
      expect(checkDocumentContent('😀'.repeat(300_000))).toBeNull();
      expect(checkDocumentContent('a'.repeat(300_001))).toBe('300,000 文字以内にしてください');
    });

    it('空・空白と改行だけは通さない', () => {
      expect(checkDocumentContent('')).toBe('中身が空です');
      expect(checkDocumentContent(' \n\r\n\t　')).toBe('中身が空です');
      expect(checkDocumentContent('\n a \n')).toBeNull();
      expect(checkDocumentContent('a\u0000b')).toBe('NUL 文字を含むファイルは登録できません');
    });
  });

  describe('readDocumentFile', () => {
    it('通れば、ファイルの名前と本文（BOM を除く）を返す', async () => {
      const result = await readDocumentFile(file('規程.md', [UTF8_BOM, '# 規程\r\n本文']));
      expect(result).toEqual({ ok: true, name: '規程.md', content: '# 規程\r\n本文' });
    });

    it('拡張子・大きさ・UTF-8・文字数・空の順に確かめる', async () => {
      // 拡張子が違えば、大きくても拡張子の理由を返す
      const bigPdf = file('a.pdf', ['a'.repeat(DOCUMENT_MAX_BYTES + 1)]);
      expect(await readDocumentFile(bigPdf)).toEqual({
        ok: false,
        reason: '.txt と .md のファイルだけ登録できます',
      });
      // 大きすぎれば、UTF-8 でなくても大きさの理由を返す
      const bigInvalid = file('a.txt', [INVALID_UTF8, 'a'.repeat(DOCUMENT_MAX_BYTES)]);
      expect(await readDocumentFile(bigInvalid)).toEqual({
        ok: false,
        reason: '1MB 以下のファイルにしてください',
      });
      expect(await readDocumentFile(file('a.txt', [INVALID_UTF8]))).toEqual({
        ok: false,
        reason: 'UTF-8 のテキストとして読めません',
      });
      // 1MB 以下でも、文字数が 300,000 を超えれば通さない
      expect(await readDocumentFile(file('a.txt', ['a'.repeat(300_001)]))).toEqual({
        ok: false,
        reason: '300,000 文字以内にしてください',
      });
      expect(await readDocumentFile(file('a.md', ['  \n']))).toEqual({
        ok: false,
        reason: '中身が空です',
      });
      // BOM だけのファイルも空
      expect(await readDocumentFile(file('a.md', [UTF8_BOM]))).toEqual({
        ok: false,
        reason: '中身が空です',
      });
    });
  });
});
