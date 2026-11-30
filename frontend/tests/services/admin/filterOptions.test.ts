import { describe, expect, it } from 'vitest';
import {
  toOptionalId,
  toProjectFilterOptions,
  toUserFilterOptions,
} from '../../../src/services/admin/filterOptions';
import { ADMIN_PROJECT, ADMIN_USER, ARCHIVED_PROJECT } from '../../helpers/adminFixtures';

describe('toUserFilterOptions', () => {
  it('先頭に「すべて」を置き、ユーザーを「表示名（ログイン ID）」で並べる', () => {
    expect(toUserFilterOptions([ADMIN_USER])).toEqual([
      { value: '', label: 'すべて' },
      { value: '2', label: '山田（yamada）' },
    ]);
  });

  it('一覧がない（読み込めていない）ときは「すべて」だけ', () => {
    expect(toUserFilterOptions(undefined)).toEqual([{ value: '', label: 'すべて' }]);
  });
});

describe('toProjectFilterOptions', () => {
  it('先頭に「すべて」を置き、プロジェクトを名前で並べる（一覧の順）', () => {
    expect(toProjectFilterOptions([ADMIN_PROJECT, ARCHIVED_PROJECT])).toEqual([
      { value: '', label: 'すべて' },
      { value: '1', label: 'サンプルプロジェクト' },
      { value: '3', label: '古いプロジェクト' },
    ]);
  });

  it('一覧がない（読み込めていない）ときは「すべて」だけ', () => {
    expect(toProjectFilterOptions(undefined)).toEqual([{ value: '', label: 'すべて' }]);
  });
});

describe('toOptionalId', () => {
  it('空（「すべて」）は undefined、ほかは数値にする', () => {
    expect(toOptionalId('')).toBeUndefined();
    expect(toOptionalId('12')).toBe(12);
  });
});
