import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as authApi from '../services/auth/authApi';
import type { AuthProject, AuthUser, MeResponse } from '../services/auth/types';

/**
 * ログインしていない理由
 * - initial：画面を開いたときにログインしていなかった
 * - logout：ログアウトした
 * - expired：ログイン中に API が 401 を返した（セッションの期限切れ、無効化など）
 */
export type LoggedOutReason = 'initial' | 'logout' | 'expired';

/** ログイン状態 */
export type AuthState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'unauthenticated'; reason: LoggedOutReason }
  | { status: 'authenticated'; user: AuthUser; projects: AuthProject[] };

type AuthContextValue = {
  state: AuthState;
  /** ログインする。失敗したときは ApiError などを投げる */
  login: (loginId: string, password: string) => Promise<void>;
  /** ログアウトする。API が失敗しても、画面のログイン状態は消す */
  logout: () => Promise<void>;
  /** ログイン状態をもう一度確かめる（サーバーに接続できなかったときの「再読み込み」） */
  reload: () => void;
  /**
   * 自分の情報（参加しているプロジェクトなど）を取り直す。「読み込み中」の表示はしない。
   * 管理画面でプロジェクトやメンバーを変えたときに呼ぶ（11_screen_user_project.md の「2.」）
   */
  refreshMe: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function toAuthenticated(me: MeResponse): AuthState {
  return { status: 'authenticated', user: me.user, projects: me.projects };
}

// ログイン状態を画面全体で共有する。ログイン状態はブラウザに保存せず、毎回 GET /api/auth/me で確かめる
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  // 値を変えると、ログイン状態の確認をやり直す
  const [checkCount, setCheckCount] = useState(0);

  useEffect(() => {
    // 画面を離れた後に結果が返ってきても、状態を更新しない
    let cancelled = false;
    authApi
      .fetchMe()
      .then((me) => {
        if (!cancelled) setState(toAuthenticated(me));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (authApi.isUnauthorizedError(error)) {
          setState({ status: 'unauthenticated', reason: 'initial' });
        } else {
          setState({ status: 'error' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [checkCount]);

  // ログイン中に API が 401 を返したら、ログイン状態を消す（ログイン画面への移動は RequireAuth が行う）
  useEffect(
    () =>
      authApi.onSessionExpired(() => {
        setState((current) =>
          current.status === 'authenticated'
            ? { status: 'unauthenticated', reason: 'expired' }
            : current,
        );
      }),
    [],
  );

  const queryClient = useQueryClient();

  const login = useCallback(
    async (loginId: string, password: string) => {
      const me = await authApi.login(loginId, password);
      // 期限切れのあとに、ほかのユーザーでログインし直したときも、前のユーザーのデータを見せない
      queryClient.clear();
      setState(toAuthenticated(me));
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // backend が止まっているなどで失敗しても、画面のログイン状態は消す
    }
    setState({ status: 'unauthenticated', reason: 'logout' });
    // ほかのユーザーでログインし直したときに、前のユーザーのデータを見せないため、キャッシュを消す
    queryClient.clear();
  }, [queryClient]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setCheckCount((count) => count + 1);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const me = await authApi.fetchMe();
      // ログアウトや、ほかのユーザーでのログインし直しで状態が変わっていたら、上書きしない
      setState((current) =>
        current.status === 'authenticated' && current.user.id === me.user.id
          ? toAuthenticated(me)
          : current,
      );
    } catch (error: unknown) {
      if (authApi.isUnauthorizedError(error)) {
        // ログイン中に 401 になった（期限切れ・無効化）ときは、ほかの API と同じく期限切れとして扱う
        setState((current) =>
          current.status === 'authenticated'
            ? { status: 'unauthenticated', reason: 'expired' }
            : current,
        );
      }
      // そのほかのエラーは、今のログイン状態のままにする（次に読み込み直したときに反映される）
    }
  }, []);

  const value = useMemo(
    () => ({ state, login, logout, reload, refreshMe }),
    [state, login, logout, reload, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** ログイン状態と操作を取得する（AuthProvider の中で使う） */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth は AuthProvider の中で使ってください');
  }
  return value;
}

/** ログイン中のユーザーとプロジェクトを取得する（RequireAuth の内側の画面で使う） */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuthenticatedUser(): { user: AuthUser; projects: AuthProject[] } {
  const { state } = useAuth();
  if (state.status !== 'authenticated') {
    throw new Error('useAuthenticatedUser はログイン中の画面で使ってください');
  }
  return { user: state.user, projects: state.projects };
}
