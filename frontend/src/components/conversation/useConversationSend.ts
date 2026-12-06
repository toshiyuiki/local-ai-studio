import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { ConversationKindApi } from '../../services/conversation/conversationKinds';
import {
  STREAM_INTERRUPTED_MESSAGE,
  applyStreamLine,
  isFinalStreamLine,
  toSendErrorAction,
  type ConversationKey,
  type LiveExchange,
  type LivePhase,
} from '../../services/conversation/conversationModel';
import type { ConversationBase, ConversationDetailBase } from '../../services/conversation/types';
import { projectQueryKeys } from '../../services/projects/queryKeys';

// 会話の画面（チャット・RAG チャット）の送信の部分（06_frontend_architecture.md の「12.」の②。
// 12_screen_chat.md の「3.」「4.」、13_screen_rag.md の「3.」）。
// 作成中のやり取り、通信中の送信、ほかの会話・画面へ移ったら通信を切る処理、会話の作成とアドレスの置き換え、
// ストリームの読み込み、停止、取り直しを扱う。useConversationScreen.ts からだけ呼ぶ。
// 送れるかの判定と、画面の状態（入力・エラー）は useConversationScreen.ts が持ち、ここからは渡された関数で変える

/** 応答を作成中のやり取り（Presenter の状態） */
type LiveState = LiveExchange & {
  /** 送信ごとの番号（前の送信の後処理が、次の送信の表示を消さないようにする） */
  runId: number;
  /** 送り先の会話（新しい会話で、会話を作る前は null） */
  conversationId: number | null;
  phase: LivePhase;
};

/** 通信中の送信（停止・ほかの画面へ移ったときに切るため） */
type ActiveRun = {
  conversationId: number | null;
  controller: AbortController;
  /** 通信を切った理由（stop：停止を押した、leave：ほかの会話・画面へ移った） */
  abortReason: 'stop' | 'leave' | null;
};

/** 送信の途中で、画面の状態（useConversationScreen.ts が持つ）を変える関数 */
export type ConversationSendCallbacks = {
  /** 送り始めた（入力欄を空にし、送信のエラー・応答の下の文言・メインの上のエラーを消す） */
  onSendStart: () => void;
  /** 入力欄が空なら、送った内容を戻す（送信に失敗した・応答が始まる前に停止したとき） */
  restoreInput: (content: string) => void;
  /** 入力欄の上に送信のエラーを出す */
  showSendError: (message: string | null) => void;
  /** 応答の下に文言を出す（error の行の detail、受信が途切れたとき） */
  showStreamNotice: (notice: string) => void;
  /** 新しい会話で作った会話へ、アドレスを置き換える（置き換えが反映されるまで状態を捨てない） */
  waitNavigation: (conversationId: number) => void;
  /** 送り先の会話が見つからなかった（404） */
  markMissing: (conversationId: number) => void;
};

export type ConversationSendOptions<
  C extends ConversationBase,
  D extends ConversationDetailBase,
  I,
> = {
  projectId: number;
  /** 会話の種類（チャット・RAG）の API・問い合わせのキー・画面のアドレス */
  api: ConversationKindApi<C, D, I>;
  /** 新しい会話で最初に送るときに、会話を作るのに使う値（RAG：選んだナレッジの ID） */
  createInput: I;
  /** アドレスの会話（新しい会話なら null） */
  conversationId: number | null;
  /** アドレスの会話のキー（ほかの会話・画面へ移ったかを見る） */
  routeKey: ConversationKey;
  /** アドレスの置き換えを待っている会話の ID（なければ null） */
  pendingNavId: number | null;
  callbacks: ConversationSendCallbacks;
};

export type ConversationSend = {
  /** この画面の会話の、作成中のやり取り（ほかの会話のものは null） */
  currentLive: LiveExchange | null;
  /** 応答を作っている（送信中・受信中） */
  generating: boolean;
  /** 送信から取り直しまでの間（タイトルの変更・削除・次の送信をさせない） */
  busy: boolean;
  /** 送る（送れるかは呼ぶ側が確かめる） */
  send: (content: string, model: string) => Promise<void>;
  /** 停止 */
  stop: () => void;
};

// 会話の画面の送信の部分（区画のフック）
export function useConversationSend<
  C extends ConversationBase,
  D extends ConversationDetailBase,
  I,
>({
  projectId,
  api,
  createInput,
  conversationId,
  routeKey,
  pendingNavId,
  callbacks,
}: ConversationSendOptions<C, D, I>): ConversationSend {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [live, setLive] = useState<LiveState | null>(null);
  const activeRunRef = useRef<ActiveRun | null>(null);
  const runIdRef = useRef(0);

  // ほかの会話・画面へ移ったら、作成中の応答の通信を切る（停止と同じ。確認は出さない）
  useEffect(() => {
    const active = activeRunRef.current;
    if (active && active.conversationId !== routeKey) {
      active.abortReason = 'leave';
      active.controller.abort();
    }
  }, [routeKey]);
  useEffect(
    () => () => {
      const active = activeRunRef.current;
      if (active) {
        active.abortReason = 'leave';
        active.controller.abort();
      }
    },
    [],
  );

  // この画面の会話の、作成中のやり取り（ほかの会話のものは出さない）
  // （アドレスの置き換えを待っている間は、新しい会話の画面に、置き換え先の会話のやり取りを出す）
  const displayedId = conversationId ?? (routeKey === null ? pendingNavId : null);
  const currentLive = live && live.conversationId === displayedId ? live : null;
  const generating =
    currentLive !== null && (currentLive.phase === 'sending' || currentLive.phase === 'streaming');
  const busy = currentLive !== null;

  /** 会話の一覧と会話の内容を取り直す */
  async function refreshConversation(id: number | null) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: api.queryKeys.conversations(projectId) }),
      id !== null
        ? queryClient.invalidateQueries({ queryKey: api.queryKeys.conversation(projectId, id) })
        : Promise.resolve(),
    ]);
  }

  /** 作成中のやり取りを変える（ほかの送信のものなら変えない） */
  function updateLive(runId: number, update: (state: LiveState) => LiveState | null) {
    setLive((state) => (state && state.runId === runId ? update(state) : state));
  }

  async function send(content: string, model: string) {
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    const run: ActiveRun = { conversationId, controller, abortReason: null };
    activeRunRef.current = run;
    let targetId = conversationId;
    let opened = false;
    let started = false;
    let finished = false;

    callbacks.onSendStart();
    setLive({
      runId,
      conversationId,
      phase: 'sending',
      model,
      userMessage: null,
      assistantText: '',
      assistantMessage: null,
    });

    try {
      if (targetId === null) {
        // 新しい会話：会話を作り、アドレスを置き換える（履歴に残さない）
        const conversation = await api.createConversation(projectId, createInput);
        const newId = conversation.id;
        targetId = newId;
        queryClient.setQueryData(
          api.queryKeys.conversation(projectId, newId),
          api.emptyDetail(conversation),
        );
        // 作った会話を、右のカラムの会話の一覧にすぐ出す（開いている会話の印を付けるため）
        void queryClient.invalidateQueries({ queryKey: api.queryKeys.conversations(projectId) });
        // 会話を作っている間に停止した・ほかの画面へ移ったときは、送らない（下の catch で扱う）
        controller.signal.throwIfAborted();
        run.conversationId = newId;
        updateLive(runId, (state) => ({ ...state, conversationId: newId }));
        callbacks.waitNavigation(newId);
        navigate(api.path(projectId, newId), { replace: true });
      }

      const lines = await api.openMessageStream(
        projectId,
        targetId,
        { content, model },
        controller.signal,
      );
      opened = true;
      const id = targetId;
      for await (const line of lines) {
        if (line.type === 'start') {
          started = true;
          // タイトルを付けたあとの会話の情報を、表示中の会話に反映する
          queryClient.setQueryData<D>(api.queryKeys.conversation(projectId, id), (old) =>
            old ? { ...old, ...line.conversation } : old,
          );
          void queryClient.invalidateQueries({
            queryKey: api.queryKeys.conversations(projectId),
          });
        }
        // 届いた行を、作成中のやり取りに反映する（届いた文字・根拠、保存したメッセージ、段階）
        updateLive(runId, (state) => applyStreamLine(state, line));
        if (line.type === 'error') callbacks.showStreamNotice(line.detail);
        if (isFinalStreamLine(line)) {
          finished = true;
          break;
        }
      }
      if (!finished) callbacks.showStreamNotice(STREAM_INTERRUPTED_MESSAGE);
    } catch (error) {
      if (controller.signal.aborted) {
        // 停止（またはほかの画面へ移った）。応答が始まる前に停止したときは、入力を戻す
        if (!started && run.abortReason === 'stop') {
          callbacks.restoreInput(content);
        }
      } else if (!opened) {
        // ストリーミングが始まる前のエラー：入力を戻す
        callbacks.restoreInput(content);
        const action = toSendErrorAction(error);
        callbacks.showSendError(action.message);
        if (action.notFound && targetId !== null) callbacks.markMissing(targetId);
        if (action.refetchProject) {
          void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
        }
      } else {
        // ストリーミングの途中で通信が切れた
        callbacks.showStreamNotice(STREAM_INTERRUPTED_MESSAGE);
      }
    } finally {
      if (activeRunRef.current === run) activeRunRef.current = null;
      updateLive(runId, (state) => ({ ...state, phase: 'finishing' }));
      // 会話の一覧（タイトル・並び）と会話の内容を取り直してから、作成中の表示を消す
      await refreshConversation(targetId);
      updateLive(runId, () => null);
    }
  }

  function stop() {
    const active = activeRunRef.current;
    if (!active) return;
    active.abortReason = 'stop';
    active.controller.abort();
  }

  return { currentLive, generating, busy, send, stop };
}
