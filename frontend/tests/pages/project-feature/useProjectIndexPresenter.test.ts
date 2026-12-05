import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import {
  NO_FEATURE_MESSAGE,
  useProjectIndexPresenter,
} from '../../../src/pages/project-feature/useProjectIndexPresenter';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { PROJECT_A, PROJECT_B, projectResponse } from '../../helpers/mockApi';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(project: ProjectResponse) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project });
}

describe('useProjectIndexPresenter', () => {
  it('有効な機能のうち最初のものへ移る', () => {
    withProject(projectResponse(PROJECT_B));

    const { result } = renderHook(() => useProjectIndexPresenter());

    // B は画像生成・RAG が有効
    expect(result.current.redirectTo).toBe('/projects/2/images');
  });

  it('有効な機能がなければ、移らずにその旨を渡す', () => {
    withProject({
      ...projectResponse(PROJECT_A),
      features: {
        chat: false,
        image: false,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });

    const { result } = renderHook(() => useProjectIndexPresenter());

    expect(result.current.redirectTo).toBeNull();
    expect(result.current.viewProps).toEqual({
      title: 'Aプロジェクト',
      message: NO_FEATURE_MESSAGE,
    });
  });
});
