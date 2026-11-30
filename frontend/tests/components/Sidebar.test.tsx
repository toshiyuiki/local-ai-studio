import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import Sidebar from '../../src/components/Sidebar';
import { ICONS } from '../../src/components/ui/icons';
import { iconNames } from '../helpers/icons';

describe('Sidebar', () => {
  it('渡した項目を、その順にリンクとして表示し、開いている画面に印を付ける', () => {
    render(
      <MemoryRouter initialEntries={['/admin/users/3']}>
        <Sidebar
          label="管理メニュー"
          items={[
            { to: '/admin', label: 'システムの状態', end: true },
            { to: '/admin/users', label: 'ユーザー' },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('navigation', { name: '管理メニュー' })).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['システムの状態', 'ユーザー']);
    // 下の階層（/admin/users/3）でも「ユーザー」に印を付け、end の「システムの状態」には付けない
    expect(screen.getByRole('link', { name: 'ユーザー' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'システムの状態' })).not.toHaveAttribute(
      'aria-current',
    );
    // 区切りを指定しなければ、区切りの線は出さない
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('separatorBefore の項目の前に区切りの線を入れる（リストを分け、区切りはリストの項目として数えない）', () => {
    render(
      <MemoryRouter initialEntries={['/projects/1/chat']}>
        <Sidebar
          label="機能メニュー"
          items={[
            { to: '/projects/1/chat', label: 'チャット' },
            { to: '/admin', label: '管理画面', separatorBefore: true },
          ]}
        />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    const separator = within(nav).getByRole('separator');
    const admin = within(nav).getByRole('link', { name: '管理画面' });
    // 区切りは「チャット」と「管理画面」の間
    expect(
      within(nav).getByRole('link', { name: 'チャット' }).compareDocumentPosition(separator) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      separator.compareDocumentPosition(admin) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(nav).getAllByRole('listitem')).toHaveLength(2);
  });

  it('いちばん上の項目の separatorBefore は無視し、線を出さない（管理者で機能の項目がないとき）', () => {
    render(
      <MemoryRouter initialEntries={['/projects/1']}>
        <Sidebar
          label="機能メニュー"
          items={[{ to: '/admin', label: '管理画面', separatorBefore: true }]}
        />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(within(nav).queryByRole('separator')).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '管理画面' })).toBeInTheDocument();
  });

  it('icon を渡した項目は、名前の前にアイコンを出し、開いている画面の項目だけ塗りにする（読み上げ名は名前だけ）', () => {
    render(
      <MemoryRouter initialEntries={['/projects/1/chat']}>
        <Sidebar
          label="機能メニュー"
          items={[
            { to: '/projects/1/chat', label: 'チャット', icon: 'chat' },
            { to: '/projects/1/images', label: '画像生成', icon: 'brush' },
            { to: '/admin', label: '管理画面' },
          ]}
        />
      </MemoryRouter>,
    );

    const chat = screen.getByRole('link', { name: 'チャット' });
    const images = screen.getByRole('link', { name: '画像生成' });
    const chatIcon = chat.querySelector('[data-icon="chat"]') as HTMLElement;
    const imagesIcon = images.querySelector('[data-icon="brush"]') as HTMLElement;
    expect(chatIcon).toHaveAttribute('aria-hidden', 'true');
    expect(chatIcon.style.getPropertyValue('--icon-url')).toContain(ICONS.chat.fill);
    expect(imagesIcon.style.getPropertyValue('--icon-url')).toContain(ICONS.brush.outline);
    // icon を渡さなければアイコンを出さない
    expect(iconNames(screen.getByRole('link', { name: '管理画面' }))).toEqual([]);
  });
});
