// 最後に使ったプロジェクトの保存・読み込み（11_screen_user_project.md の「2.」）。
// ブラウザ（localStorage）にだけ保存し、サーバーには保存しない。
// localStorage が使えないとき（プライベートモードなど）は、保存・読み込みをしない

/** localStorage のキー */
export const LAST_PROJECT_STORAGE_KEY = 'las.lastProjectId';

/** 最後に使ったプロジェクトの ID を読む。保存されていない・読めないときは null */
export function loadLastProjectId(): number | null {
  try {
    const value = window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY);
    if (value === null || !/^[1-9][0-9]*$/.test(value)) return null;
    return Number(value);
  } catch {
    return null;
  }
}

/** 最後に使ったプロジェクトの ID を保存する。保存できないときは何もしない */
export function saveLastProjectId(projectId: number): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, String(projectId));
  } catch {
    // 保存できなくても、画面の動きには影響しない
  }
}

/**
 * `/` を開いたときに移るプロジェクトを決める。
 * 最後に使ったプロジェクトに参加していればそれ、なければ一覧の先頭（名前の順）。参加していなければ null
 */
export function chooseProject(
  projects: readonly { id: number }[],
  lastProjectId: number | null,
): number | null {
  if (lastProjectId !== null && projects.some((project) => project.id === lastProjectId)) {
    return lastProjectId;
  }
  return projects[0]?.id ?? null;
}
