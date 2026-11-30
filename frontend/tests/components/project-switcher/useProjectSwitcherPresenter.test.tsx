import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectSwitcherPresenter } from '../../../src/components/project-switcher/useProjectSwitcherPresenter';
import { useAuthenticatedUser } from '../../../src/contexts/AuthContext';
import { MEMBER_ME, PROJECT_A, PROJECT_B, USER_ME } from '../../helpers/mockApi';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthenticatedUser: vi.fn() }));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

/** 指定したパスを開いているとして Presenter を動かす */
function renderPresenter(path: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
  );
  return renderHook(() => useProjectSwitcherPresenter(), { wrapper }).result;
}

describe('useProjectSwitcherPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A：チャット・画像生成、B：画像生成・RAG
    vi.mocked(useAuthenticatedUser).mockReturnValue(MEMBER_ME);
  });

  it('プロジェクトの画面では、選んでいるプロジェクトの名前を出し、印を付ける', () => {
    const result = renderPresenter('/projects/2/images');

    expect(result.current.viewProps.label).toBe('Bプロジェクト');
    expect(result.current.viewProps.disabled).toBe(false);
    expect(result.current.viewProps.items).toEqual([
      { id: 1, name: 'Aプロジェクト', selected: false },
      { id: 2, name: 'Bプロジェクト', selected: true },
    ]);
  });

  it.each(['/admin', '/account/password', '/'])(
    'プロジェクトの画面でないとき（%s）は「プロジェクトを選択」',
    (path) => {
      const result = renderPresenter(path);

      expect(result.current.viewProps.label).toBe('プロジェクトを選択');
      expect(result.current.viewProps.items.every((item) => !item.selected)).toBe(true);
    },
  );

  it('参加していないプロジェクトの画面では「プロジェクトを選択」', () => {
    const result = renderPresenter('/projects/9/chat');
    expect(result.current.viewProps.label).toBe('プロジェクトを選択');
  });

  it('参加しているプロジェクトがないときは「プロジェクトがありません」で、押せない', () => {
    vi.mocked(useAuthenticatedUser).mockReturnValue(USER_ME);

    const result = renderPresenter('/');

    expect(result.current.viewProps.label).toBe('プロジェクトがありません');
    expect(result.current.viewProps.disabled).toBe(true);
  });

  it('選ぶと、そのプロジェクトの同じ機能の画面へ移る', () => {
    const result = renderPresenter('/projects/1/images');

    result.current.viewProps.onSelect(2);

    expect(navigate).toHaveBeenCalledWith('/projects/2/images');
  });

  it('移った先でその機能が無効なら、そのプロジェクトの最初の機能へ移る（/projects/{id}）', () => {
    const result = renderPresenter('/projects/1/chat');

    result.current.viewProps.onSelect(2);

    expect(navigate).toHaveBeenCalledWith('/projects/2');
  });

  it('プロジェクトの画面でないときに選ぶと、/projects/{id} へ移る', () => {
    const result = renderPresenter('/admin/users');

    result.current.viewProps.onSelect(1);

    expect(navigate).toHaveBeenCalledWith('/projects/1');
  });

  describe('画像ライブラリの画面から切り替える（17_screen_layout.md の「3.」）', () => {
    const searchA = { ...PROJECT_A, features: { ...PROJECT_A.features, image_search: true } };
    const searchB = { ...PROJECT_B, features: { ...PROJECT_B.features, image_search: true } };

    it('移った先で画像検索が有効なら、そのプロジェクトの画像ライブラリの画面へ移る', () => {
      vi.mocked(useAuthenticatedUser).mockReturnValue({
        ...MEMBER_ME,
        projects: [searchA, searchB],
      });
      const result = renderPresenter('/projects/1/image-libraries');

      expect(result.current.viewProps.label).toBe('Aプロジェクト');
      result.current.viewProps.onSelect(2);

      expect(navigate).toHaveBeenCalledWith('/projects/2/image-libraries');
    });

    it('移った先で画像検索が無効なら、そのプロジェクトの最初の機能へ移る（/projects/{id}）', () => {
      vi.mocked(useAuthenticatedUser).mockReturnValue({
        ...MEMBER_ME,
        projects: [searchA, PROJECT_B],
      });
      const result = renderPresenter('/projects/1/image-libraries');

      result.current.viewProps.onSelect(2);

      expect(navigate).toHaveBeenCalledWith('/projects/2');
    });
  });
});
