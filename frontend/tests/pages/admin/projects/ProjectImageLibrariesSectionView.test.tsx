import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectImageLibrariesSectionView, {
  type ProjectImageLibrariesSectionViewProps,
} from '../../../../src/pages/admin/projects/ProjectImageLibrariesSectionView';

function renderView(props: Partial<ProjectImageLibrariesSectionViewProps> = {}) {
  const viewProps: ProjectImageLibrariesSectionViewProps = {
    status: null,
    notices: [],
    imageLibraries: [
      { id: 1, label: 'キャラクター資料', checked: true },
      { id: 2, label: '古い資料（アーカイブ済み）', checked: true },
    ],
    canSave: false,
    saving: false,
    message: null,
    onReload: vi.fn(),
    onChange: vi.fn(),
    onSave: vi.fn(),
    ...props,
  };
  render(
    <MemoryRouter>
      <ProjectImageLibrariesSectionView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ProjectImageLibrariesSectionView', () => {
  it('画像ライブラリのチェックボックスを並べ、変えたら渡した関数を呼ぶ', async () => {
    const user = userEvent.setup();
    const props = renderView({ canSave: true });

    expect(
      screen.getByRole('heading', { level: 2, name: '利用できる画像ライブラリ' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '割り当てる画像ライブラリ' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: '古い資料（アーカイブ済み）' }));
    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.onChange).toHaveBeenCalledWith(2, false);
    expect(props.onSave).toHaveBeenCalled();
  });

  it('画像検索が無効のときの注意を出す', () => {
    renderView({ notices: ['画像検索が無効のため、メンバーはこの画像ライブラリを使えません'] });
    expect(
      screen.getByText('画像検索が無効のため、メンバーはこの画像ライブラリを使えません'),
    ).toBeInTheDocument();
  });

  it('画像ライブラリがないときは、その旨と一覧へのリンクを出す', () => {
    renderView({ imageLibraries: [] });

    expect(screen.getByText('画像ライブラリがありません')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '画像ライブラリの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/image-libraries',
    );
  });

  it('変えていないときは保存できない', () => {
    renderView();
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });
});
