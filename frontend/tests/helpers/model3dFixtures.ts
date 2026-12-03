import type { Model3dItem, Model3dItemSummary } from '../../src/services/model3d/types';

// 3D モデルの画面・API のテストで使うデータ（26_api_model3d.md の「4.」の「3D モデルの情報」）

/** 手本の台本 */
export const MUG_SCRIPT = 'mug = cyl(0.04, 0.1, segs=32, z0=0)\n  | shell(0.004, open_top=true)';

/** 3D モデルの情報（台本を含む） */
export function model3dItem(overrides: Partial<Model3dItem> = {}): Model3dItem {
  return {
    id: 12,
    title: 'マグカップ',
    script: MUG_SCRIPT,
    size: [0.116, 0.08, 0.1],
    vertex_count: 410,
    face_count: 820,
    components: 1,
    watertight: true,
    warnings: [],
    glb_size: 89652,
    elapsed_ms: 16,
    forma_version: '0.4.2',
    created_at: '2026-12-03T10:00:00Z',
    ...overrides,
  };
}

/** 一覧の 1 件（台本を含まない） */
export function model3dSummary(overrides: Partial<Model3dItemSummary> = {}): Model3dItemSummary {
  const item: Partial<Model3dItem> = model3dItem();
  // 一覧には台本を含まない
  delete item.script;
  return { ...(item as Model3dItemSummary), ...overrides };
}
