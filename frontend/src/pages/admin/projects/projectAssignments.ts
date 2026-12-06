// プロジェクトの詳細の「利用できるナレッジ」「利用できる画像ライブラリ」の区画で使う Model
// （13_screen_rag.md の「2.」、16_screen_image_search.md の「3.」）。
// 2つの区画は作りが同じため、kind で切り替える（06_frontend_architecture.md の「9.」）

/** どちらの区画か（ナレッジか画像ライブラリか） */
export type AssignmentKind = 'knowledgeBases' | 'imageLibraries';

/** 区画の文言 */
export type AssignmentTexts = {
  /** 見出し */
  heading: string;
  /** 見出しの要素の id */
  headingId: string;
  /** チェックボックスの並びの見出し */
  legend: string;
  /** 並べるものがないときの文言 */
  emptyMessage: string;
  /** 並べるものがないときに出す、一覧の画面へのリンク */
  listLink: { to: string; label: string };
  /** 機能（RAG・画像検索）が無効なプロジェクトで出す注意 */
  featureDisabledNotice: string;
  /** 割り当てを読み込めなかったときの文言に使う名前 */
  assignedLoadTarget: string;
  /** 一覧を読み込めなかったときの文言に使う名前 */
  allLoadTarget: string;
  /** チェックボックスの name の前につける文字列 */
  checkboxNamePrefix: string;
};

export const ASSIGNMENT_TEXTS: Record<AssignmentKind, AssignmentTexts> = {
  knowledgeBases: {
    heading: '利用できるナレッジ',
    headingId: 'project-knowledge-bases-heading',
    legend: '割り当てるナレッジ',
    emptyMessage: 'ナレッジがありません',
    listLink: { to: '/admin/knowledge-bases', label: 'ナレッジの一覧へ' },
    featureDisabledNotice: 'RAG が無効のため、メンバーはこのナレッジを使えません',
    assignedLoadTarget: '利用できるナレッジ',
    allLoadTarget: 'ナレッジの一覧',
    checkboxNamePrefix: 'knowledge_base_',
  },
  imageLibraries: {
    heading: '利用できる画像ライブラリ',
    headingId: 'project-image-libraries-heading',
    legend: '割り当てる画像ライブラリ',
    emptyMessage: '画像ライブラリがありません',
    listLink: { to: '/admin/image-libraries', label: '画像ライブラリの一覧へ' },
    featureDisabledNotice: '画像検索が無効のため、メンバーはこの画像ライブラリを使えません',
    assignedLoadTarget: '利用できる画像ライブラリ',
    allLoadTarget: '画像ライブラリの一覧',
    checkboxNamePrefix: 'image_library_',
  },
};

/** 一覧のもの（ナレッジ・画像ライブラリ）のうち、この区画で使う値 */
export type AssignableItem = { id: number; name: string; is_archived: boolean };

/** チェックボックス 1つ分の元になる値 */
export type AssignmentOption = {
  id: number;
  name: string;
  /** アーカイブしている（割り当てているものだけが並ぶ） */
  archived: boolean;
};

/** 名前の順に並べるための比較 */
function compareNames(a: AssignmentOption, b: AssignmentOption): number {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id - b.id;
}

/**
 * チェックボックスに並べるものを作る（名前の順）。
 * アーカイブしていないものと、割り当てているもの（アーカイブしたものも）を並べる
 * @param all 一覧（アーカイブしたものも含む）
 * @param assigned プロジェクトに割り当てているもの
 */
export function toAssignmentOptions(
  all: readonly AssignableItem[],
  assigned: readonly AssignableItem[],
): AssignmentOption[] {
  const options = new Map<number, AssignmentOption>();
  for (const item of all) {
    if (!item.is_archived) options.set(item.id, { id: item.id, name: item.name, archived: false });
  }
  for (const item of assigned) {
    if (options.has(item.id)) continue;
    // 一覧の値が新しければそちらを使う（名前の変更・アーカイブの解除の直後など）
    const latest = all.find((candidate) => candidate.id === item.id);
    options.set(item.id, {
      id: item.id,
      name: latest?.name ?? item.name,
      archived: latest?.is_archived ?? item.is_archived,
    });
  }
  return [...options.values()].sort(compareNames);
}

/** チェックボックスの文言（アーカイブしたものには「（アーカイブ済み）」と添える） */
export function assignmentOptionLabel(option: AssignmentOption): string {
  return option.archived ? `${option.name}（アーカイブ済み）` : option.name;
}

/** 「利用できるナレッジ」「利用できる画像ライブラリ」の区画に渡す値 */
export type ProjectAssignmentSectionProps = {
  kind: AssignmentKind;
  projectId: number;
  /** プロジェクトで機能（ナレッジは RAG、画像ライブラリは画像検索）が有効か（保存済みの値） */
  featureEnabled: boolean;
};
