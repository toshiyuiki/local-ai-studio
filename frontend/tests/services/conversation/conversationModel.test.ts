import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  applyStreamLine,
  buildMessageItems,
  chooseDefaultModel,
  deleteConfirmMessage,
  isFinalStreamLine,
  savedSourcesItem,
  sourceTitle,
  statusNote,
  toConversationLoadStatus,
  toConversationKey,
  toMutationErrorMessage,
  toSendErrorAction,
  toSourcesItem,
  type ConversationQueryState,
  type LiveExchange,
  type LivePhase,
} from '../../../src/services/conversation/conversationModel';
import { chatMessage, conversation } from '../../helpers/chatStream';
import { ragMessage, source } from '../../helpers/ragStream';

describe('statusNote・deleteConfirmMessage', () => {
  it('停止・エラーの応答に添える文言', () => {
    expect(statusNote('completed')).toBeNull();
    expect(statusNote('interrupted')).toBe('（停止しました）');
    expect(statusNote('error')).toBe('（エラーで応答を作れませんでした）');
  });

  it('削除の確認の文言', () => {
    expect(deleteConfirmMessage({ title: 'Docker' })).toBe(
      '「Docker」を削除します。元に戻すことはできません',
    );
  });
});

describe('chooseDefaultModel', () => {
  const allowed = ['gemma3:270m', 'qwen2.5:0.5b'];

  it('この会話で最後に使ったモデルが許可されていればそれ', () => {
    const messages = [
      chatMessage(1, 'user', 'a', { model: 'gemma3:270m' }),
      chatMessage(2, 'assistant', 'b', { model: 'qwen2.5:0.5b' }),
    ];
    expect(chooseDefaultModel(allowed, messages)).toBe('qwen2.5:0.5b');
  });

  it('最後に使ったモデルが許可されていない・メッセージがないときは、一覧の先頭', () => {
    expect(chooseDefaultModel(allowed, [chatMessage(1, 'user', 'a', { model: 'old' })])).toBe(
      'gemma3:270m',
    );
    expect(chooseDefaultModel(allowed, [])).toBe('gemma3:270m');
    expect(chooseDefaultModel(allowed, undefined)).toBe('gemma3:270m');
  });

  it('使える LLM がなければ null', () => {
    expect(chooseDefaultModel([], [])).toBeNull();
  });
});

describe('buildMessageItems', () => {
  const saved = [
    chatMessage(1, 'user', '質問'),
    chatMessage(2, 'assistant', '途中', { status: 'interrupted' }),
  ];
  const live: LiveExchange = {
    model: 'gemma3:270m',
    userMessage: null,
    assistantText: '',
    assistantMessage: null,
  };

  it('保存したメッセージを古い順に並べ、応答にはモデル名と状態の文言を付ける', () => {
    expect(buildMessageItems(saved, null)).toEqual([
      { key: 'message-1', role: 'user', content: '質問', model: null, note: null, waiting: false },
      {
        key: 'message-2',
        role: 'assistant',
        content: '途中',
        model: 'qwen2.5:0.5b',
        note: '（停止しました）',
        waiting: false,
      },
    ]);
  });

  it('start の行が届くまでは、作成中のやり取りを出さない', () => {
    expect(buildMessageItems(saved, live)).toHaveLength(2);
  });

  it('start のあとは、ユーザーのメッセージと応答（文字がなければ待っている表示）を足す', () => {
    const user = chatMessage(3, 'user', '次の質問', { model: 'gemma3:270m' });

    const waiting = buildMessageItems(saved, { ...live, userMessage: user });
    expect(waiting.slice(2)).toEqual([
      expect.objectContaining({ key: 'message-3', content: '次の質問' }),
      expect.objectContaining({ key: 'live-assistant', model: 'gemma3:270m', waiting: true }),
    ]);

    const streaming = buildMessageItems(saved, {
      ...live,
      userMessage: user,
      assistantText: 'こんに',
    });
    expect(streaming[3]).toEqual(
      expect.objectContaining({ content: 'こんに', waiting: false, note: null }),
    );
  });

  it('取り直した会話にもう入っているメッセージは、重ねて出さない', () => {
    const user = chatMessage(3, 'user', '次の質問');
    const assistant = chatMessage(4, 'assistant', '答え', { status: 'error' });

    const items = buildMessageItems([...saved, user, assistant], {
      ...live,
      userMessage: user,
      assistantText: '答え',
      assistantMessage: assistant,
    });

    expect(items.map((item) => item.key)).toEqual([
      'message-1',
      'message-2',
      'message-3',
      'message-4',
    ]);
    expect(items[3].note).toBe('（エラーで応答を作れませんでした）');
  });

  it('done のあと、取り直す前は、保存した応答を出す', () => {
    const user = chatMessage(3, 'user', '次の質問');
    const assistant = chatMessage(4, 'assistant', '答え');

    const items = buildMessageItems(saved, {
      ...live,
      userMessage: user,
      assistantText: '答え',
      assistantMessage: assistant,
    });

    expect(items.map((item) => item.key)).toEqual([
      'message-1',
      'message-2',
      'message-3',
      'message-4',
    ]);
  });
});

describe('toSendErrorAction', () => {
  it('400：API のメッセージを出し、プロジェクトを取り直す', () => {
    expect(
      toSendErrorAction(
        new ApiError(400, 'x', { detail: 'このモデルはこのプロジェクトでは使えません' }),
      ),
    ).toEqual({
      message: 'このモデルはこのプロジェクトでは使えません',
      refetchProject: true,
      notFound: false,
    });
  });

  it('403：プロジェクトを取り直す', () => {
    expect(toSendErrorAction(new ApiError(403, 'x'))).toEqual({
      message: null,
      refetchProject: true,
      notFound: false,
    });
  });

  it('404：「会話が見つかりません」の表示に変える', () => {
    expect(toSendErrorAction(new ApiError(404, 'x')).notFound).toBe(true);
  });

  it('409：API のメッセージを出す', () => {
    expect(
      toSendErrorAction(
        new ApiError(409, 'x', { detail: '応答を作成中です。終わってから送ってください' }),
      ),
    ).toEqual({
      message: '応答を作成中です。終わってから送ってください',
      refetchProject: false,
      notFound: false,
    });
  });

  it('401：何も出さない（期限切れとして api/client.ts が扱う）', () => {
    expect(toSendErrorAction(new ApiError(401, 'x'))).toEqual({
      message: null,
      refetchProject: false,
      notFound: false,
    });
  });

  it('そのほか・通信のエラー：「送信できませんでした（エラー番号）」', () => {
    expect(toSendErrorAction(new ApiError(500, 'x')).message).toBe('送信できませんでした（500）');
    expect(toSendErrorAction(new TypeError('Failed to fetch')).message).toBe(
      '送信できませんでした（サーバーに接続できませんでした）',
    );
  });
});

describe('エラーの文言', () => {
  it('変更・削除（API のメッセージがあればそれ）', () => {
    expect(
      toMutationErrorMessage(new ApiError(404, 'x', { detail: '会話が見つかりません' }), '削除'),
    ).toBe('会話が見つかりません');
    expect(toMutationErrorMessage(new ApiError(500, 'x'), '削除')).toBe(
      '削除できませんでした（500）',
    );
    expect(toMutationErrorMessage(new TypeError('x'), '保存')).toBe(
      '保存できませんでした（サーバーに接続できませんでした）',
    );
  });
});

describe('toConversationKey', () => {
  it('なければ新しい会話（null）、数字なら ID、それ以外は invalid', () => {
    expect(toConversationKey(undefined)).toBeNull();
    expect(toConversationKey('10')).toBe(10);
    expect(toConversationKey('abc')).toBe('invalid');
  });
});

describe('applyStreamLine・isFinalStreamLine', () => {
  const initial: LiveExchange & { phase: LivePhase; runId: number } = {
    runId: 1,
    phase: 'sending',
    model: 'qwen2.5:0.5b',
    userMessage: null,
    assistantText: '',
    assistantMessage: null,
  };

  it('start：ユーザーのメッセージを入れて受信中にする（ほかの項目は残す）', () => {
    const user = chatMessage(1, 'user', 'こんにちは');
    const next = applyStreamLine(initial, {
      type: 'start',
      conversation: conversation(10, 'こんにちは'),
      user_message: user,
    });
    expect(next).toEqual({ ...initial, phase: 'streaming', userMessage: user });
  });

  it('delta：応答の文字を足す', () => {
    const streaming = { ...initial, phase: 'streaming' as const, assistantText: 'こん' };
    expect(applyStreamLine(streaming, { type: 'delta', content: 'にちは' }).assistantText).toBe(
      'こんにちは',
    );
  });

  it('done・error：保存した応答を入れて、終わりの段階にする', () => {
    const reply = chatMessage(2, 'assistant', 'こんにちは');
    expect(applyStreamLine(initial, { type: 'done', assistant_message: reply })).toEqual({
      ...initial,
      phase: 'finishing',
      assistantMessage: reply,
    });
    const failed = chatMessage(2, 'assistant', '', { status: 'error' });
    expect(
      applyStreamLine(initial, { type: 'error', detail: 'x', assistant_message: failed }),
    ).toEqual({ ...initial, phase: 'finishing', assistantMessage: failed });
  });

  it('最後の行は done と error だけ', () => {
    const reply = chatMessage(2, 'assistant', 'x');
    expect(isFinalStreamLine({ type: 'done', assistant_message: reply })).toBe(true);
    expect(isFinalStreamLine({ type: 'error', detail: 'x', assistant_message: reply })).toBe(true);
    expect(isFinalStreamLine({ type: 'delta', content: 'x' })).toBe(false);
  });
});

describe('toConversationLoadStatus', () => {
  const loaded: ConversationQueryState = {
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
  };

  it('ID の形が正しくない・送信で 404 と分かった会話は「見つかりません」', () => {
    expect(toConversationLoadStatus('invalid', null, false, loaded)).toEqual({ kind: 'notFound' });
    expect(toConversationLoadStatus(10, 10, true, loaded)).toEqual({ kind: 'notFound' });
  });

  it('新しい会話と、取得できた会話は表示する（null）', () => {
    expect(toConversationLoadStatus(null, null, false, { ...loaded, isPending: true })).toBeNull();
    expect(toConversationLoadStatus(10, null, true, loaded)).toBeNull();
  });

  it('取得中・失敗のあとの取り直しの間は読み込み中', () => {
    expect(toConversationLoadStatus(10, null, false, { ...loaded, isPending: true })).toEqual({
      kind: 'loading',
    });
    const error = new ApiError(500, 'x');
    expect(
      toConversationLoadStatus(10, null, true, {
        ...loaded,
        isError: true,
        isFetching: true,
        error,
      }),
    ).toEqual({ kind: 'loading' });
  });

  it('404 は「見つかりません」、そのほかはエラーの文言', () => {
    expect(
      toConversationLoadStatus(10, null, false, {
        ...loaded,
        isError: true,
        error: new ApiError(404, 'x'),
      }),
    ).toEqual({ kind: 'notFound' });
    expect(
      toConversationLoadStatus(10, null, true, {
        ...loaded,
        isError: true,
        error: new ApiError(500, 'x'),
      }),
    ).toEqual({ kind: 'error', message: '会話を読み込めませんでした（500）' });
  });
});

describe('根拠の表示（RAG）', () => {
  it('sourceTitle：「[順位] 文書名」。削除した文書には「（削除済み）」', () => {
    expect(sourceTitle(source(1))).toBe('[1] 経費精算.md');
    expect(sourceTitle(source(2, { document_id: null, document_name: '旧規程.md' }))).toBe(
      '[2] 旧規程.md（削除済み）',
    );
  });

  it('toSourcesItem：件数の見出しと、順位の順の一覧。0件なら「参考にした文書はありません」', () => {
    expect(toSourcesItem([source(2), source(1, { content: 'a\nb' })])).toEqual({
      kind: 'list',
      summary: '参考にした文書（2件）',
      items: [
        { key: 'source-1', title: '[1] 経費精算.md', content: 'a\nb' },
        { key: 'source-2', title: '[2] 経費精算.md', content: 'チャンク2' },
      ],
    });
    expect(toSourcesItem([])).toEqual({ kind: 'none', message: '参考にした文書はありません' });
  });

  it('savedSourcesItem：根拠が空で、完了していない応答（error・interrupted）には出さない', () => {
    expect(savedSourcesItem(ragMessage(2, 'assistant', '', { status: 'error' }))).toBeNull();
    expect(savedSourcesItem(ragMessage(2, 'assistant', '', { status: 'interrupted' }))).toBeNull();
    expect(
      savedSourcesItem(
        ragMessage(2, 'assistant', 'x', { status: 'interrupted', sources: [source(1)] }),
      ),
    ).toEqual(expect.objectContaining({ kind: 'list' }));
    expect(
      savedSourcesItem(ragMessage(2, 'assistant', 'x', { status: 'error', sources: [source(1)] })),
    ).toEqual(expect.objectContaining({ kind: 'list' }));
    expect(savedSourcesItem(ragMessage(2, 'assistant', 'x'))).toEqual({
      kind: 'none',
      message: '参考にした文書はありません',
    });
  });

  it('applyStreamLine：sources の行で根拠を入れる', () => {
    const state = {
      model: 'm',
      userMessage: null,
      assistantText: '',
      assistantMessage: null,
      phase: 'streaming' as LivePhase,
    };
    expect(applyStreamLine(state, { type: 'sources', sources: [source(1)] })).toEqual({
      ...state,
      sources: [source(1)],
    });
  });

  it('buildMessageItems：withSources なら、応答に根拠を付ける（ユーザーのメッセージには付けない）', () => {
    const saved = [
      ragMessage(1, 'user', '質問'),
      ragMessage(2, 'assistant', '答え', { sources: [source(1)] }),
    ];
    const items = buildMessageItems(saved, null, true);
    expect(items[0].sources).toBeUndefined();
    expect(items[1].sources).toEqual(
      expect.objectContaining({ kind: 'list', summary: '参考にした文書（1件）' }),
    );
    // チャット（withSources なし）では付けない
    expect(buildMessageItems(saved, null)[1].sources).toBeUndefined();
  });

  it('buildMessageItems：作成中の応答は、sources の行が届くまで「文書を探しています…」、届いたら根拠', () => {
    const live: LiveExchange = {
      model: 'm',
      userMessage: ragMessage(1, 'user', '質問'),
      assistantText: '',
      assistantMessage: null,
    };
    expect(buildMessageItems([], live, true)[1]).toEqual(
      expect.objectContaining({
        key: 'live-assistant',
        waiting: true,
        sources: { kind: 'searching', message: '文書を探しています…' },
      }),
    );
    expect(buildMessageItems([], { ...live, sources: [] }, true)[1].sources).toEqual({
      kind: 'none',
      message: '参考にした文書はありません',
    });
    expect(buildMessageItems([], { ...live, sources: [source(1)] }, true)[1].sources).toEqual(
      expect.objectContaining({ kind: 'list' }),
    );
    // チャットでは「文書を探しています…」を出さない
    expect(buildMessageItems([], live)[1].sources).toBeUndefined();
  });
});
