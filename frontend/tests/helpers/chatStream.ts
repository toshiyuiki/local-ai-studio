import type { ChatMessage, ChatStreamLine, Conversation } from '../../src/services/chat/types';
import type { RagStreamLine } from '../../src/services/rag/types';

// チャットのテストで使うデータと、少しずつ届くストリーミングの作り方

const CREATED_AT = '2026-11-14T10:00:00Z';

/** 会話の情報 */
export function conversation(id: number, title: string | null = null): Conversation {
  return { id, title, created_at: CREATED_AT, updated_at: CREATED_AT };
}

/** メッセージの情報 */
export function chatMessage(
  id: number,
  role: ChatMessage['role'],
  content: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    role,
    content,
    model: 'qwen2.5:0.5b',
    status: 'completed',
    created_at: CREATED_AT,
    ...overrides,
  };
}

/** AbortError（fetch を AbortController で止めたときのエラー） */
export function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/**
 * テストから1行ずつ送れるストリーミング（openMessageStream の偽物が返す値）。
 * signal が止められたら、待っている読み込みを AbortError で失敗させる（fetch と同じ動き）
 */
export function createLineChannel<T extends { type: string } = ChatStreamLine>() {
  const queue: T[] = [];
  let ended = false;
  let failure: unknown = null;
  let wake: (() => void) | null = null;

  function notify() {
    wake?.();
    wake = null;
  }

  return {
    /** 行を送る */
    push(line: T) {
      queue.push(line);
      notify();
    },
    /** 終わる（done・error のあとに呼ぶ。呼ばずに end すると「途切れた」になる） */
    end() {
      ended = true;
      notify();
    },
    /** 通信のエラーで失敗させる */
    fail(error: unknown) {
      failure = error;
      notify();
    },
    /** 読む側（signal が止められたら AbortError） */
    async *iterate(signal: AbortSignal): AsyncGenerator<T> {
      const onAbort = () => notify();
      signal.addEventListener('abort', onAbort);
      try {
        for (;;) {
          if (signal.aborted) throw abortError();
          if (failure) throw failure;
          const line = queue.shift();
          if (line) {
            yield line;
            continue;
          }
          if (ended) return;
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },
  };
}

/** バイトのストリームを作る（文字列を UTF-8 にして、指定した区切りで少しずつ流す） */
export function byteStream(chunks: readonly (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

/** テストから少しずつ流せるバイトのストリーム（画面全体のテストで、fetch のレスポンスの本文に使う） */
export function controllableByteStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    stream,
    /** 1行（JSON）を送る */
    pushLine(line: ChatStreamLine | RagStreamLine) {
      controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
    },
    close() {
      controller.close();
    },
  };
}
