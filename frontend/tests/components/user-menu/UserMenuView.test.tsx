import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import UserMenuView, {
  type UserMenuViewProps,
} from '../../../src/components/user-menu/UserMenuView';
import { THEME_OPTIONS } from '../../../src/services/theme/themePreference';
import { iconNames } from '../../helpers/icons';

function renderView(overrides: Partial<UserMenuViewProps> = {}) {
  const props: UserMenuViewProps = {
    displayName: '管理者さん',
    initial: '管',
    isAdmin: true,
    onAdmin: vi.fn(),
    onUsage: vi.fn(),
    onPasswordChange: vi.fn(),
    themeOptions: THEME_OPTIONS,
    theme: 'dark',
    onThemeChange: vi.fn(),
    onLogout: vi.fn(),
    ...overrides,
  };
  render(
    <div>
      <UserMenuView {...props} />
      <p>メニューの外</p>
    </div>,
  );
  return {
    props,
    user: userEvent.setup(),
    button: screen.getByRole('button', { name: /管理者さん|山田太郎/ }),
  };
}

describe('UserMenuView', () => {
  it('表示名と「管理者」を表示し、最初は閉じている', () => {
    const { button } = renderView();

    expect(button).toHaveTextContent('管理者さん');
    expect(button).toHaveTextContent('管理者');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('管理者でなければ「管理者」を表示しない', () => {
    const { button } = renderView({ displayName: '山田太郎', isAdmin: false });

    expect(button).toHaveTextContent('山田太郎');
    expect(button).not.toHaveTextContent('管理者');
  });

  it('表示名を押すと開き、もう一度押すと閉じる', async () => {
    const { user, button } = renderView();

    await user.click(button);
    expect(screen.getByRole('menu', { name: 'ユーザーメニュー' })).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');

    await user.click(button);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('管理者のときは「管理画面」を出し、選ぶとメニューが閉じて onAdmin が呼ばれる', async () => {
    const { props, user, button } = renderView();

    await user.click(button);
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual(['管理画面', '利用状況', 'パスワードの変更', 'ログアウト']);

    await user.click(screen.getByRole('menuitem', { name: '管理画面' }));

    expect(props.onAdmin).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('管理者でなければ「管理画面」を出さない', async () => {
    const { user, button } = renderView({ displayName: '山田太郎', isAdmin: false });

    await user.click(button);

    expect(screen.queryByRole('menuitem', { name: '管理画面' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'パスワードの変更' })).toBeInTheDocument();
  });

  it('一般ユーザーにも「利用状況」を「パスワードの変更」の前に出し、選ぶと onUsage が呼ばれる', async () => {
    const { props, user, button } = renderView({ displayName: '山田太郎', isAdmin: false });

    await user.click(button);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      '利用状況',
      'パスワードの変更',
      'ログアウト',
    ]);
    await user.click(screen.getByRole('menuitem', { name: '利用状況' }));

    expect(props.onUsage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('「パスワードの変更」を選ぶと、メニューが閉じて onPasswordChange が呼ばれる', async () => {
    const { props, user, button } = renderView();

    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'パスワードの変更' }));

    expect(props.onPasswordChange).toHaveBeenCalledTimes(1);
    expect(props.onLogout).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('テーマ：「パスワードの変更」と「ログアウト」の間に、区切りと「テーマ」のまとまりで 3 つを並べ、今の選択に印を付ける', async () => {
    const { user, button } = renderView({ theme: 'light' });

    await user.click(button);
    const menu = screen.getByRole('menu');
    // メニューの並び（区切りの線も含める）
    expect(
      [
        ...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="separator"]'),
      ].map((element) =>
        element.getAttribute('role') === 'separator' ? '---' : element.textContent,
      ),
    ).toEqual([
      '管理画面',
      '利用状況',
      'パスワードの変更',
      '---',
      'OS に合わせる',
      '暗い',
      '明るい',
      '---',
      'ログアウト',
    ]);
    const group = within(menu).getByRole('group', { name: 'テーマ' });
    const radios = within(group).getAllByRole('menuitemradio');
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    // アイコン（選んでいる項目だけ右に check）
    expect(radios.map((radio) => iconNames(radio))).toEqual([
      ['brightness_auto'],
      ['dark_mode'],
      ['light_mode', 'check'],
    ]);
  });

  it('テーマを選ぶと、メニューが閉じて onThemeChange が選んだ値で呼ばれる', async () => {
    const { props, user, button } = renderView();

    await user.click(button);
    await user.click(screen.getByRole('menuitemradio', { name: 'OS に合わせる' }));

    expect(props.onThemeChange).toHaveBeenCalledWith('system');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('「ログアウト」を選ぶと、メニューが閉じて onLogout が呼ばれる', async () => {
    const { props, user, button } = renderView();

    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'ログアウト' }));

    expect(props.onLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('メニューの外を押したとき、Esc キーを押したときに閉じる', async () => {
    const { user, button } = renderView();

    await user.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByText('メニューの外'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('頭文字の丸いアイコンと開く印を出し、開いている間は上向きにする。どちらも読み上げ名には含めない', async () => {
    const { user, button } = renderView({ displayName: '山田太郎', initial: '山', isAdmin: false });

    expect(button).toHaveTextContent('山山田太郎');
    expect(iconNames(button)).toEqual(['keyboard_arrow_down']);
    expect(button).toHaveAccessibleName('山田太郎');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');

    await user.click(button);
    expect(iconNames(button)).toEqual(['keyboard_arrow_up']);
    expect(button).toHaveAccessibleName('山田太郎');
  });

  it('管理者のときは、読み上げ名が「表示名 管理者」になる', () => {
    const { button } = renderView();

    expect(button).toHaveAccessibleName(/^管理者さん\s?管理者$/);
  });
});
