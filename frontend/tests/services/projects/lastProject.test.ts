import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_PROJECT_STORAGE_KEY,
  chooseProject,
  loadLastProjectId,
  saveLastProjectId,
} from '../../../src/services/projects/lastProject';

describe('lastProject', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('保存した ID を読める', () => {
    expect(loadLastProjectId()).toBeNull();

    saveLastProjectId(5);

    expect(window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY)).toBe('5');
    expect(loadLastProjectId()).toBe(5);
  });

  it.each(['', 'abc', '0', '-1', '1.5'])('保存された値（%s）が ID の形でなければ null', (value) => {
    window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, value);
    expect(loadLastProjectId()).toBeNull();
  });

  it('localStorage が使えないときは、読み込みは null、保存は何もしない（エラーにしない）', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(loadLastProjectId()).toBeNull();
    expect(() => saveLastProjectId(1)).not.toThrow();
  });

  describe('chooseProject', () => {
    const projects = [{ id: 3 }, { id: 1 }, { id: 2 }];

    it('最後に使ったプロジェクトに参加していれば、それを選ぶ', () => {
      expect(chooseProject(projects, 2)).toBe(2);
    });

    it('最後に使ったプロジェクトに参加していない・保存されていなければ、先頭を選ぶ', () => {
      expect(chooseProject(projects, 9)).toBe(3);
      expect(chooseProject(projects, null)).toBe(3);
    });

    it('参加しているプロジェクトがなければ null', () => {
      expect(chooseProject([], 1)).toBeNull();
    });
  });
});
