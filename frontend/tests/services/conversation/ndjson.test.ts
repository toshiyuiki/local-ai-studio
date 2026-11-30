import { describe, expect, it } from 'vitest';
import {
  NdjsonParseError,
  createNdjsonParser,
  readNdjson,
} from '../../../src/services/conversation/ndjson';
import { byteStream } from '../../helpers/chatStream';

/** ストリームを最後まで読み、値を並べて返す */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<unknown[]> {
  const values: unknown[] = [];
  for await (const value of readNdjson(stream)) values.push(value);
  return values;
}

describe('createNdjsonParser', () => {
  it('1行が途中で分かれて届いても、改行がそろったところで1行として読む', () => {
    const parser = createNdjsonParser();

    expect(parser.push('{"type":"del')).toEqual([]);
    expect(parser.push('ta","content":"あ"}')).toEqual([]);
    expect(parser.push('\n')).toEqual([{ type: 'delta', content: 'あ' }]);
    expect(parser.flush()).toEqual([]);
  });

  it('複数の行がまとめて届いたら、すべて読む（続きの途中の行はためておく）', () => {
    const parser = createNdjsonParser();

    expect(parser.push('{"a":1}\n{"a":2}\n{"a":')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(parser.push('3}\n')).toEqual([{ a: 3 }]);
  });

  it('最後の行に改行がなくても、flush で読む', () => {
    const parser = createNdjsonParser();

    expect(parser.push('{"a":1}\n{"a":2}')).toEqual([{ a: 1 }]);
    expect(parser.flush()).toEqual([{ a: 2 }]);
  });

  it('空の行と、行末の \\r は無視する', () => {
    const parser = createNdjsonParser();

    expect(parser.push('{"a":1}\r\n\n  \n{"a":2}\r\n')).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('JSON として読めない行は NdjsonParseError', () => {
    const parser = createNdjsonParser();

    expect(() => parser.push('{"a":\n')).toThrow(NdjsonParseError);
  });
});

describe('readNdjson', () => {
  it('バイトの区切りで、行も文字（UTF-8）も分かれて届いても読む', async () => {
    const bytes = new TextEncoder().encode('{"content":"日本語"}\n{"content":"です"}\n');
    // 「日」（3バイト）の途中で区切る
    const split = 14;

    const values = await readAll(byteStream([bytes.slice(0, split), bytes.slice(split)]));

    expect(values).toEqual([{ content: '日本語' }, { content: 'です' }]);
  });

  it('まとめて届いた行と、改行のない最後の行を読む', async () => {
    const values = await readAll(byteStream(['{"a":1}\n{"a":2}\n{"a":', '3}']));

    expect(values).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
  });

  it('JSON として読めない行があれば、NdjsonParseError を投げる', async () => {
    await expect(readAll(byteStream(['{"a":1}\nnot json\n']))).rejects.toBeInstanceOf(
      NdjsonParseError,
    );
  });

  it('途中で読むのをやめたら、ストリームの読み込みも止める', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":1}\n{"a":2}\n'));
      },
      cancel() {
        cancelled = true;
      },
    });

    for await (const value of readNdjson(stream)) {
      expect(value).toEqual({ a: 1 });
      break;
    }

    expect(cancelled).toBe(true);
  });
});
