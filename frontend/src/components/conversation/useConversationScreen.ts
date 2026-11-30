import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { isForbiddenError } from '../../services/errors/loadErrors';
import { conversationTitle } from '../../services/conversation/format';
import { checkMessage } from '../../services/conversation/validation';
import type { ConversationKindApi } from '../../services/conversation/conversationKinds';
import {
  EMPTY_CONVERSATION_MESSAGE,
  NO_LLM_MESSAGE,
  STREAM_INTERRUPTED_MESSAGE,
  WAITING_MESSAGE,
  applyStreamLine,
  buildMessageItems,
  chooseDefaultModel,
  deleteConfirmMessage,
  isFinalStreamLine,
  toConversationLoadStatus,
  toConversationKey,
  toMutationErrorMessage,
  toSendErrorAction,
  type ConversationKey,
  type LiveExchange,
  type LivePhase,
} from '../../services/conversation/conversationModel';
import type { ConversationBase, ConversationDetailBase } from '../../services/conversation/types';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import type { ProjectResponse } from '../../services/projects/types';
import type { ProjectFeatureViewProps } from '../ProjectFeatureView';
import type { KnowledgeBaseSelectProps } from './ConversationComposerView';
import type { ConversationRenameDialogProps } from './ConversationRenameDialog';
import type { ConversationViewProps } from './ConversationView';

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

/** 会話ごとの画面の状態（ほかの会話・新しい会話へ移ったら、まとめて捨てる） */
type ConversationUiState = {
  /** 入力欄の内容 */
  input: string;
  /** 選んだモデル（選んでいなければ null で、最初の値を使う） */
  modelChoice: string | null;
  /** 入力欄の上に出す送信のエラー */
  sendError: string | null;
  /** 応答の下に出す文言（error の行の detail、受信が途切れたとき） */
  streamNotice: string | null;
  /** メインの上に出すエラー（削除の失敗） */
  pageError: string | null;
  deleteConfirmOpen: boolean;
  renameOpen: boolean;
};

const INITIAL_UI: ConversationUiState = {
  input: '',
  modelChoice: null,
  sendError: null,
  streamNotice: null,
  pageError: null,
  deleteConfirmOpen: false,
  renameOpen: false,
};

/** 会話の画面の、種類ごとに変わるところ */
export type ConversationScreenOptions<
  C extends ConversationBase,
  D extends ConversationDetailBase,
  I,
> = {
  /** ProjectLayout が取得したプロジェクト */
  project: ProjectResponse;
  /** 会話の種類（チャット・RAG）の API・問い合わせのキー・画面のアドレス */
  api: ConversationKindApi<C, D, I>;
  /** 新しい会話で最初に送るときに、会話を作るのに使う値（RAG：選んだナレッジの ID） */
  createInput: I;
  /** ナレッジの選択欄（RAG の新しい会話のときだけ。出さなければ null か省略） */
  knowledgeBase?: KnowledgeBaseSelectProps | null;
  /**
   * 送れないときに、入力欄の場所に出す文言（送れるなら null）。
   * 使える LLM がないときの文言は、これより先に共通で決める
   * @param detail 開いている会話の内容（新しい会話・読み込み中は undefined）
   */
  composerBlock?: (detail: D | undefined) => string | null;
  /** タイトルの下に出す文言（RAG の「ナレッジ：○○」。なければ null） */
  subtitle?: (detail: D) => string | null;
};

export type ConversationScreen = {
  /** 機能が無効なプロジェクトのときの表示（「この機能はこのプロジェクトでは使えません」）。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: Omit<ConversationViewProps, 'renameDialog'>;
  /** タイトルの変更のダイアログ（開いていなければ null。Page が組み立てる） */
  renameDialog: ConversationRenameDialogProps | null;
  /**
   * 画面の状態がどの会話のものか（アドレスの会話が変わると変わる）。
   * 呼び出し側が、会話ごとの状態（RAG のナレッジの選択など）を捨てるのに使う
   */
  scope: ConversationKey;
};

// 会話の画面（チャット・RAG チャット）で共通の Presenter のフック（12_screen_chat.md の「3.」「4.」、13_screen_rag.md の「3.」）。
// （feature/3-chat の useChatPresenter の中身。feature/4-rag-chat で、種類（options.api）で切り替える形にした）
// /chat と /chat/:conversationId（RAG は /rag と /rag/:conversationId）で同じ部品を使い、
// 新しい会話から会話の画面へアドレスを置き換えても、状態（作成中の応答）を作り直さない。
// 画面での確認は表示のためだけで、メンバー・機能・会話の持ち主・ナレッジはサーバーが確かめる
export function useConversationScreen<
  C extends ConversationBase,
  D extends ConversationDetailBase,
  I,
>(options: ConversationScreenOptions<C, D, I>): ConversationScreen {
  const { project, api, createInput } = options;
  const projectId = project.id;
  const kind = api.kind;
  const enabled = project.features[api.feature];
  const allowedModels = project.llm_models;
  const params = useParams();
  const routeKey = toConversationKey(params.conversationId);
  const conversationId = typeof routeKey === 'number' ? routeKey : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // 画面の状態がどの会話のものか。アドレスの会話が変わったら、入力・エラーを捨てる
  const [scope, setScope] = useState<ConversationKey>(routeKey);
  // 新しい会話で送って、アドレスの置き換えを待っている会話の ID。
  // React Router はアドレスの更新を startTransition の中で行うため、置き換えが画面に反映されるまでの間も、
  // 反映されたときも、状態を捨てない
  const [pendingNavId, setPendingNavId] = useState<number | null>(null);
  const [ui, setUi] = useState<ConversationUiState>(INITIAL_UI);
  const { input, modelChoice, sendError, streamNotice, pageError, deleteConfirmOpen, renameOpen } =
    ui;
  const [missingConversationId, setMissingConversationId] = useState<number | null>(null);
  const [live, setLive] = useState<LiveState | null>(null);
  if (pendingNavId !== null && routeKey === pendingNavId) {
    // 新しい会話からのアドレスの置き換えが反映された：状態はそのまま引き継ぐ
    setScope(routeKey);
    setPendingNavId(null);
  } else if (scope !== routeKey && !(pendingNavId !== null && routeKey === null)) {
    setScope(routeKey);
    setPendingNavId(null);
    setUi(INITIAL_UI);
  }

  /** 会話ごとの画面の状態の一部を変える（ほかの項目は、その時点の値のまま残す） */
  function patchUi(patch: Partial<ConversationUiState>) {
    setUi((state) => ({ ...state, ...patch }));
  }

  /** 入力欄が空なら、送った内容を戻す（送信に失敗した・応答が始まる前に停止したとき） */
  function restoreInput(content: string) {
    setUi((state) => (state.input === '' ? { ...state, input: content } : state));
  }

  const activeRunRef = useRef<ActiveRun | null>(null);
  const runIdRef = useRef(0);

  const detailQuery = useQuery({
    queryKey: api.queryKeys.conversation(projectId, conversationId ?? 0),
    queryFn: () => api.fetchConversation(projectId, conversationId ?? 0),
    enabled: enabled && conversationId !== null && conversationId !== missingConversationId,
  });
  const detail = conversationId !== null ? detailQuery.data : undefined;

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

  // 読み込みが 403（機能が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(detailQuery.error);
  useEffect(() => {
    if (forbidden) {
      void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
    }
  }, [forbidden, projectId, queryClient]);

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteConversation(projectId, id),
    onSuccess: (_data, id) => {
      patchUi({ deleteConfirmOpen: false });
      queryClient.removeQueries({ queryKey: api.queryKeys.conversation(projectId, id) });
      void queryClient.invalidateQueries({ queryKey: api.queryKeys.conversations(projectId) });
      navigate(api.path(projectId));
    },
    onError: (error) => {
      patchUi({ deleteConfirmOpen: false, pageError: toMutationErrorMessage(error, '削除') });
    },
  });

  // この画面の会話の、作成中のやり取り（ほかの会話のものは出さない）
  // （アドレスの置き換えを待っている間は、新しい会話の画面に、置き換え先の会話のやり取りを出す）
  const displayedId = conversationId ?? (routeKey === null ? pendingNavId : null);
  const currentLive = live && live.conversationId === displayedId ? live : null;
  const generating =
    currentLive !== null && (currentLive.phase === 'sending' || currentLive.phase === 'streaming');
  const busy = currentLive !== null;

  const model =
    modelChoice !== null && allowedModels.includes(modelChoice)
      ? modelChoice
      : chooseDefaultModel(allowedModels, detail?.messages);
  // 送れないときの文言（使える LLM がない → 種類ごとの理由（RAG のナレッジ）の順に見る）
  const blockedMessage =
    model === null ? NO_LLM_MESSAGE : (options.composerBlock?.(detail) ?? null);
  const messageCheck = checkMessage(input);
  const canSend = messageCheck.canSend && !busy && model !== null && blockedMessage === null;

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

  async function send() {
    if (!canSend || model === null) return;
    const content = input;
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    const run: ActiveRun = { conversationId, controller, abortReason: null };
    activeRunRef.current = run;
    let targetId = conversationId;
    let opened = false;
    let started = false;
    let finished = false;

    patchUi({ sendError: null, streamNotice: null, pageError: null, input: '' });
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
        setPendingNavId(newId);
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
        if (line.type === 'error') patchUi({ streamNotice: line.detail });
        if (isFinalStreamLine(line)) {
          finished = true;
          break;
        }
      }
      if (!finished) patchUi({ streamNotice: STREAM_INTERRUPTED_MESSAGE });
    } catch (error) {
      if (controller.signal.aborted) {
        // 停止（またはほかの画面へ移った）。応答が始まる前に停止したときは、入力を戻す
        if (!started && run.abortReason === 'stop') {
          restoreInput(content);
        }
      } else if (!opened) {
        // ストリーミングが始まる前のエラー：入力を戻す
        restoreInput(content);
        const action = toSendErrorAction(error);
        patchUi({ sendError: action.message });
        if (action.notFound && targetId !== null) setMissingConversationId(targetId);
        if (action.refetchProject) {
          void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
        }
      } else {
        // ストリーミングの途中で通信が切れた
        patchUi({ streamNotice: STREAM_INTERRUPTED_MESSAGE });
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

  const messages = buildMessageItems(detail?.messages ?? [], currentLive, api.showSources);
  const featureLabel = featureInfo(api.feature).label;

  return {
    disabledViewProps: enabled ? null : { title: featureLabel, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      status: toConversationLoadStatus(
        routeKey,
        missingConversationId,
        detail !== undefined,
        detailQuery,
      ),
      newConversationPath: api.path(projectId),
      onReload: () => void detailQuery.refetch(),
      newConversationTitle: featureLabel,
      header:
        conversationId !== null && detail
          ? { title: conversationTitle(detail), actionsEnabled: !busy }
          : null,
      subtitle: conversationId !== null && detail ? (options.subtitle?.(detail) ?? null) : null,
      pageError,
      messages,
      emptyMessage: conversationId === null ? EMPTY_CONVERSATION_MESSAGE : null,
      waitingMessage: WAITING_MESSAGE,
      streamNotice,
      composer:
        model !== null && blockedMessage === null
          ? {
              knowledgeBase: options.knowledgeBase ?? null,
              models: allowedModels,
              model,
              input,
              inputError: messageCheck.error,
              sendError,
              canSend,
              generating,
              onModelChange: (value) => patchUi({ modelChoice: value }),
              onInputChange: (value) => patchUi({ input: value }),
              onSubmit: () => void send(),
              onStop: stop,
            }
          : null,
      composerUnavailableMessage: blockedMessage ?? NO_LLM_MESSAGE,
      onRename: () => {
        if (!busy) patchUi({ renameOpen: true });
      },
      onDelete: () => {
        if (!busy) patchUi({ pageError: null, deleteConfirmOpen: true });
      },
      deleteConfirm:
        deleteConfirmOpen && detail
          ? { message: deleteConfirmMessage(detail), busy: deleteMutation.isPending }
          : null,
      onDeleteConfirm: () => {
        if (conversationId !== null && !deleteMutation.isPending) {
          deleteMutation.mutate(conversationId);
        }
      },
      onDeleteCancel: () => {
        if (!deleteMutation.isPending) patchUi({ deleteConfirmOpen: false });
      },
    },
    renameDialog:
      renameOpen && conversationId !== null && detail
        ? {
            kind,
            projectId,
            conversationId,
            initialTitle: detail.title ?? '',
            onClose: () => patchUi({ renameOpen: false }),
          }
        : null,
    scope,
  };
}
