import { describe, expect, it } from 'vitest';
import {
  changedProjectFields,
  removeMemberConfirmMessage,
  toFeatureCheckboxes,
  toProjectDraft,
} from '../../../../src/pages/admin/projects/projectForm';
import { ADMIN_PROJECT } from '../../../helpers/adminFixtures';

describe('projectForm', () => {
  it('機能のチェックボックスを、チャット → 画像生成 → RAG → 画像検索 → 3D モデル → 効果音 → ボイスの順に作る', () => {
    expect(
      toFeatureCheckboxes({
        chat: true,
        image: false,
        rag: true,
        image_search: true,
        model3d: false,
        sound: true,
        voice: true,
      }),
    ).toEqual([
      { key: 'chat', label: 'チャット', checked: true },
      { key: 'image', label: '画像生成', checked: false },
      { key: 'rag', label: 'RAG', checked: true },
      { key: 'image_search', label: '画像検索', checked: true },
      { key: 'model3d', label: '3D モデル', checked: false },
      { key: 'sound', label: '効果音', checked: true },
      { key: 'voice', label: 'ボイス', checked: true },
    ]);
  });

  it('変えた項目だけを取り出す。機能も、変えた機能だけ', () => {
    const draft = toProjectDraft(ADMIN_PROJECT);
    expect(changedProjectFields(ADMIN_PROJECT, draft)).toEqual({});
    expect(
      changedProjectFields(ADMIN_PROJECT, {
        ...draft,
        description: '新しい説明',
        features: { ...draft.features, image: true },
      }),
    ).toEqual({ description: '新しい説明', features: { image: true } });
    expect(changedProjectFields(ADMIN_PROJECT, { ...draft, name: '新しい名前' })).toEqual({
      name: '新しい名前',
    });
  });

  it('メンバーから外す確認の文言', () => {
    expect(removeMemberConfirmMessage('山田')).toBe(
      '山田さんをメンバーから外します。チャット履歴などのデータは残ります',
    );
  });
});
