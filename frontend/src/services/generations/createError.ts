import { ApiError } from '../../api/client';

// 生成のジョブ（画像生成・効果音・ボイス）の作成（「生成する」）のエラーを、画面ですることに変える
// 共通の処理（06_frontend_architecture.md の「11.」の①。14_screen_image.md・19_screen_sound.md・
// 1A_screen_voice.md の「3.」の送信のエラー）

/** 生成の作成のエラーのときにすること（3 画面で共通の部分） */
export type CreateErrorActionBase = {
  /** 入力欄の上に出す文言（なければ null） */
  message: string | null;
  /** プロジェクトの情報を取り直すか（機能の有効・無効や、使えるモデルが変わったため） */
  refetchProject: boolean;
};

/** 画面ごとに決める扱い */
export type CreateErrorRules = {
  /** API の文言を出す状態（なければ「生成を始められませんでした（状態）」） */
  detailStatuses: readonly number[];
  /** 403 のほかに、プロジェクトの情報を取り直す状態 */
  refetchProjectStatuses: readonly number[];
};

/**
 * 生成の作成のエラーを、画面ですることに変える。
 * 接続できない・401・403・それ以外は 3 画面で同じ。API の文言を出す状態と、
 * プロジェクトを取り直す状態は rules で渡す
 */
export function toCreateErrorActionWith(
  error: unknown,
  rules: CreateErrorRules,
): CreateErrorActionBase {
  if (!(error instanceof ApiError)) {
    return {
      message: '生成を始められませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
    };
  }
  const { status } = error;
  if (status === 401) {
    // 期限切れ（api/client.ts がログイン画面へ移す）
    return { message: null, refetchProject: false };
  }
  if (status === 403) {
    // 機能が無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
    return { message: error.detail ?? null, refetchProject: true };
  }
  const refetchProject = rules.refetchProjectStatuses.includes(status);
  if (rules.detailStatuses.includes(status)) {
    return {
      message: error.detail ?? `生成を始められませんでした（${status}）`,
      refetchProject,
    };
  }
  return { message: `生成を始められませんでした（${status}）`, refetchProject };
}
