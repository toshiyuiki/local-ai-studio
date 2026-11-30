// NDJSON（1行に1つの JSON）の読み込み（12_screen_chat.md の「4.」。チャットと RAG の送信で共通に使う）。
// 通信では、1行が途中で分かれて届いたり、複数の行がまとめて届いたりするため、
// 届いた文字列をためておき、改行が来たところで1行として JSON を読む

/** JSON として読めない行があったときのエラー */
export class NdjsonParseError extends Error {
  /** 読めなかった行 */
  readonly line: string;

  constructor(line: string) {
    super('NDJSON の行を JSON として読めませんでした');
    this.name = 'NdjsonParseError';
    this.line = line;
  }
}

/** 1行を JSON として読む（行末の \r は除く。空の行は undefined） */
function parseLine(rawLine: string): { value: unknown } | undefined {
  const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
  if (line.trim() === '') return undefined;
  try {
    return { value: JSON.parse(line) };
  } catch {
    throw new NdjsonParseError(line);
  }
}

/** NDJSON を少しずつ読む処理 */
export type NdjsonParser = {
  /** 届いた文字列を足し、改行までそろった行を JSON として返す（残りはためておく） */
  push: (chunk: string) => unknown[];
  /** 最後に呼ぶ。改行で終わっていない最後の行があれば、それを返す */
  flush: () => unknown[];
};

/**
 * NDJSON を少しずつ読む処理を作る。
 * @throws NdjsonParseError JSON として読めない行があったとき（push・flush から投げる）
 */
export function createNdjsonParser(): NdjsonParser {
  let buffer = '';

  function takeLines(lines: string[]): unknown[] {
    const values: unknown[] = [];
    for (const line of lines) {
      const parsed = parseLine(line);
      if (parsed) values.push(parsed.value);
    }
    return values;
  }

  return {
    push(chunk) {
      buffer += chunk;
      const lines = buffer.split('\n');
      // 最後の要素は、まだ改行が来ていない行（途中まで）
      buffer = lines.pop() ?? '';
      return takeLines(lines);
    },
    flush() {
      const rest = buffer;
      buffer = '';
      return takeLines([rest]);
    },
  };
}

/**
 * バイトのストリーム（fetch のレスポンスの本文）を NDJSON として読み、1行ずつ JSON の値を返す。
 * 文字（UTF-8）がバイトの区切りで分かれて届いても、正しく読む。
 * 読み込みを途中でやめたときは、ストリームの読み込みも止める。
 * @throws NdjsonParseError JSON として読めない行があったとき
 */
export async function* readNdjson(stream: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parser = createNdjsonParser();
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield* parser.push(decoder.decode(value, { stream: true }));
    }
    finished = true;
    yield* parser.push(decoder.decode());
    yield* parser.flush();
  } finally {
    if (!finished) {
      // 途中でやめた・エラーになったときは、ストリームの読み込みを止める（エラーは無視する）
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}

/** ストリーミングの行の形が想定と違うときのエラー（チャット・RAG で共通） */
export class StreamLineFormatError extends Error {
  constructor() {
    super('ストリーミングの行の形が正しくありません');
    this.name = 'StreamLineFormatError';
  }
}

/**
 * JSON の値を、ストリーミングの行の型にする（行の形は `type` だけで見分ける）。
 * @param types その API の行の `type` の一覧
 * @throws StreamLineFormatError `type` が想定と違うとき
 */
export function toStreamLine<T extends { type: string }>(
  value: unknown,
  types: ReadonlySet<string>,
): T {
  if (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    types.has(value.type)
  ) {
    return value as T;
  }
  throw new StreamLineFormatError();
}
