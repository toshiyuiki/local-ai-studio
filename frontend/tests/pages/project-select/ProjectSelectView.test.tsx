import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import ProjectSelectView from '../../../src/pages/project-select/ProjectSelectView';

const MESSAGE =
  '参加しているプロジェクトがありません。管理者にプロジェクトへの追加を依頼してください';

describe('ProjectSelectView', () => {
  it('参加していない旨を表示する。一般ユーザーには管理画面へのリンクを出さない', () => {
    render(
      <MemoryRouter>
        <ProjectSelectView isAdmin={false} />
      </MemoryRouter>,
    );

    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('管理者には、プロジェクトの管理へのリンクも出す', () => {
    render(
      <MemoryRouter>
        <ProjectSelectView isAdmin />
      </MemoryRouter>,
    );

    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'プロジェクトの管理へ' })).toHaveAttribute(
      'href',
      '/admin/projects',
    );
  });
});
