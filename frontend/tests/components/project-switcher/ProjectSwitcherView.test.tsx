import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ProjectSwitcherView, {
  type ProjectSwitcherViewProps,
} from '../../../src/components/project-switcher/ProjectSwitcherView';
import { iconNames } from '../../helpers/icons';

function renderView(overrides: Partial<ProjectSwitcherViewProps> = {}) {
  const props: ProjectSwitcherViewProps = {
    label: 'Aプロジェクト',
    disabled: false,
    items: [
      { id: 1, name: 'Aプロジェクト', selected: true },
      { id: 2, name: 'Bプロジェクト', selected: false },
    ],
    onSelect: vi.fn(),
    ...overrides,
  };
  render(
    <div>
      <ProjectSwitcherView {...props} />
      <p>メニューの外</p>
    </div>,
  );
  return { props, user: userEvent.setup(), button: screen.getByRole('button') };
}

describe('ProjectSwitcherView', () => {
  it('選んでいるプロジェクトの名前を出し、押すと一覧が開き、選んでいるものに印（check のアイコン）を付ける', async () => {
    const { user, button } = renderView();

    expect(button).toHaveTextContent('Aプロジェクト');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(button);

    expect(screen.getByRole('menu', { name: 'プロジェクト' })).toBeInTheDocument();
    const a = screen.getByRole('menuitemradio', { name: 'Aプロジェクト' });
    const b = screen.getByRole('menuitemradio', { name: 'Bプロジェクト' });
    expect(a).toHaveAttribute('aria-checked', 'true');
    expect(a.querySelector('[data-icon="check"]')).toBeInTheDocument();
    expect(b).toHaveAttribute('aria-checked', 'false');
    expect(b.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
  });

  it('プロジェクトを選ぶと、閉じて onSelect が呼ばれる', async () => {
    const { props, user, button } = renderView();

    await user.click(button);
    await user.click(screen.getByRole('menuitemradio', { name: 'Bプロジェクト' }));

    expect(props.onSelect).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('外を押したとき、Esc キーを押したときに閉じる', async () => {
    const { user, button } = renderView();

    await user.click(button);
    await user.click(screen.getByText('メニューの外'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(button);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('押せないとき（プロジェクトがない）は、押しても開かない', async () => {
    const { user, button } = renderView({
      label: 'プロジェクトがありません',
      disabled: true,
      items: [],
    });

    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('プロジェクトがありません');
    await user.click(button);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('フォルダのアイコン・「プロジェクト」の小さい文字・名前・開く印を並べ、開いている間は上向きにする（読み上げ名は名前だけ）', async () => {
    const { user, button } = renderView();

    expect(button).toHaveTextContent('プロジェクトAプロジェクト');
    expect(iconNames(button)).toEqual(['folder_open', 'keyboard_arrow_down']);
    expect(button).toHaveAccessibleName('Aプロジェクト');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(iconNames(button)).toEqual(['folder_open', 'keyboard_arrow_up']);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(iconNames(button)).toEqual(['folder_open', 'keyboard_arrow_down']);
  });

  it('押せないときは開く印を出さない', () => {
    const { button } = renderView({
      label: 'プロジェクトがありません',
      disabled: true,
      items: [],
    });

    expect(iconNames(button)).toEqual(['folder_open']);
    expect(button).toHaveAccessibleName('プロジェクトがありません');
  });
});
