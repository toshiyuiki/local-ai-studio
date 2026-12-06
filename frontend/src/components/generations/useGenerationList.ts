import { useEffect, useState } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { isLoadingQuery, toLoadErrorMessage } from '../../services/errors/loadErrors';
import { toOperationErrorMessage } from '../../services/errors/operationErrors';
import {
  generationsRefetchInterval,
  type GenerationStatusFields,
} from '../../services/generations/generationStatus';
import type {
  GenerationListItemBase,
  GenerationListStatus,
  GenerationListViewProps,
} from './GenerationListView';
import { useElapsedNow } from './useElapsedNow';

// 画像生成・効果音・ボイスの Presenter で共通の、生成の一覧の処理（06_frontend_architecture.md の「11.」の③。
// 14_screen_image.md・19_screen_sound.md・1A_screen_voice.md の「3.」の「生成の一覧」）。
// 2 秒ごとの取り直し・経過時間・取り消し・削除（確認のダイアログ）・一覧の上のエラーを扱う。
// 入力欄・送信（作成）・403 で取り直す処理は、各画面の Presenter が持つ

/** 生成のうち、一覧の処理に使う値 */
type GenerationBase = Pick<GenerationStatusFields, 'status'> & { id: number };

/** 画面ごとの API と問い合わせのキー（描き直しのたびに作り直さないよう、モジュールの定数で渡す） */
export type GenerationListApi<Generation> = {
  /** 生成の一覧の問い合わせのキー */
  queryKey: (projectId: number) => readonly unknown[];
  fetchList: (projectId: number) => Promise<Generation[]>;
  cancel: (projectId: number, id: number) => Promise<unknown>;
  remove: (projectId: number, id: number) => Promise<unknown>;
};

export type UseGenerationListOptions<Generation, Item> = {
  projectId: number;
  /** 機能が有効か（無効なら一覧を読まない） */
  enabled: boolean;
  api: GenerationListApi<Generation>;
  /** 一覧の1件を作る */
  toItem: (generation: Generation, projectId: number, now: number) => Item;
  /** 生成がないときの文言 */
  emptyMessage: string;
  /** 削除の確認の文言 */
  deleteConfirmMessage: string;
  /** 「同じ設定で入力」を押したとき（入力欄に写すのは各画面の Presenter） */
  onReuse: (generation: Generation) => void;
};

export type GenerationList<Generation, Item extends GenerationListItemBase> = {
  /** 生成の一覧の問い合わせ（403 で取り直す処理に使う） */
  generationsQuery: UseQueryResult<Generation[]>;
  /** 一覧の View に渡す値 */
  listViewProps: GenerationListViewProps<Item>;
};

/** 一覧の状態（ほかのプロジェクトへ移ったら捨てる） */
type ListState<Generation> = {
  /** 一覧の上に出すエラー（取り消し・削除の失敗） */
  message: string | null;
  /** 削除の確認をしている生成 */
  deleting: Generation | null;
};

const INITIAL_LIST_STATE: ListState<never> = { message: null, deleting: null };

/** 取り消し・削除で送る値（送ったときのプロジェクトの ID を入れる） */
type GenerationVariables = { projectId: number; id: number };

/** 生成の一覧を取り直す */
function refreshGenerationsOf<Generation>(
  queryClient: QueryClient,
  api: GenerationListApi<Generation>,
  projectId: number,
) {
  return queryClient.invalidateQueries({ queryKey: api.queryKey(projectId) });
}

// 生成の一覧の処理（取得・取り直し・経過時間・取り消し・削除・確認・一覧の上のエラー）
export function useGenerationList<
  Generation extends GenerationBase,
  Item extends GenerationListItemBase,
>({
  projectId,
  enabled,
  api,
  toItem,
  emptyMessage,
  deleteConfirmMessage,
  onReuse,
}: UseGenerationListOptions<Generation, Item>): GenerationList<Generation, Item> {
  const queryClient = useQueryClient();
  const [state, setState] = useState<ListState<Generation>>(INITIAL_LIST_STATE);

  /** 一覧の状態の一部を変える */
  function patchState(patch: Partial<ListState<Generation>>) {
    setState((current) => ({ ...current, ...patch }));
  }

  // ほかのプロジェクトへ移ったら、一覧の上のエラー・削除の確認を捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setState(INITIAL_LIST_STATE);
  }

  const generationsQuery = useQuery({
    queryKey: api.queryKey(projectId),
    queryFn: () => api.fetchList(projectId),
    enabled,
    // 待ち・生成中の生成がある間だけ、2 秒ごとに取り直す（画面を離れれば止まる。エラーの間は止める）
    refetchInterval: (query) => generationsRefetchInterval(query.state),
  });
  const generations = generationsQuery.data ?? [];

  // 生成中の生成がある間、経過時間を 1 秒ごとに数え直す
  const now = useElapsedNow(generationsQuery.data);

  // 送信の API は、送ったときのプロジェクトの ID を変数に入れて送る（3D モデルの画面と同じ作り。14_screen_image.md）。
  // useMutation に渡した設定には取り直し（送ったプロジェクトの ID を使う。画面から外れても行う）だけを置き、
  // エラーの表示などは mutate の呼び出しごとの callback に置く（プロジェクトを切り替えたら下の reset で外す）
  const cancelMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      api.cancel(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, api, sentProjectId),
    // 409（すでに終わっていた）などは、今の一覧を取り直す（文言は呼び出しごとの callback で出す）
    onError: (_, { projectId: sentProjectId }) => {
      void refreshGenerationsOf(queryClient, api, sentProjectId);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      api.remove(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, api, sentProjectId),
    onError: (_, { projectId: sentProjectId }) => {
      void refreshGenerationsOf(queryClient, api, sentProjectId);
    },
  });

  // ほかのプロジェクトへ移ったら（画面は作り直されない）、前のプロジェクトで送っている途中の送信から、この画面を外す。
  // 外した送信の呼び出しごとの callback（エラーの表示など）は動かない。取り直しは送ったプロジェクトの ID で行う
  const { reset: resetCancel } = cancelMutation;
  const { reset: resetDelete } = deleteMutation;
  useEffect(() => {
    return () => {
      resetCancel();
      resetDelete();
    };
  }, [projectId, resetCancel, resetDelete]);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す（切り替えた先では押せる。
  // 切り替えてから上の reset が動くまでの 1 回の描画でも出さないため）
  const canceling = cancelMutation.isPending && cancelMutation.variables?.projectId === projectId;
  const deletingNow = deleteMutation.isPending && deleteMutation.variables?.projectId === projectId;

  function cancel(id: number) {
    if (canceling) return;
    patchState({ message: null });
    cancelMutation.mutate(
      { projectId, id },
      {
        // 409（すでに終わっていた）などは、API のメッセージを出す
        onError: (error) => patchState({ message: toOperationErrorMessage(error, '取り消し') }),
      },
    );
  }

  function confirmDelete(id: number) {
    if (deletingNow) return;
    deleteMutation.mutate(
      { projectId, id },
      {
        onError: (error) => patchState({ message: toOperationErrorMessage(error, '削除') }),
        onSettled: () => patchState({ deleting: null }),
      },
    );
  }

  function listStatus(): GenerationListStatus | null {
    if (isLoadingQuery(generationsQuery)) return { kind: 'loading' };
    if (generationsQuery.isError) {
      return { kind: 'error', message: toLoadErrorMessage(generationsQuery.error, '生成の一覧') };
    }
    return null;
  }

  const busyId = canceling
    ? (cancelMutation.variables?.id ?? null)
    : deletingNow
      ? (deleteMutation.variables?.id ?? null)
      : null;
  const { deleting } = state;

  return {
    generationsQuery,
    listViewProps: {
      status: listStatus(),
      items: generations.map((generation) => toItem(generation, projectId, now)),
      message: state.message,
      busyId,
      emptyMessage,
      onReload: () => void generationsQuery.refetch(),
      onCancel: cancel,
      onReuse: (id) => {
        const generation = generations.find((g) => g.id === id);
        if (generation) onReuse(generation);
      },
      onDelete: (id) => {
        const generation = generations.find((g) => g.id === id);
        if (!generation) return;
        patchState({ message: null, deleting: generation });
      },
      confirm: deleting
        ? {
            title: '生成を削除する',
            message: deleteConfirmMessage,
            confirmLabel: '削除する',
            danger: true,
            busy: deletingNow,
            onConfirm: () => confirmDelete(deleting.id),
            onCancel: () => {
              if (!deletingNow) patchState({ deleting: null });
            },
          }
        : null,
    },
  };
}
