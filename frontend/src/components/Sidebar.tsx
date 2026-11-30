import { Fragment } from 'react';
import { NavLink } from 'react-router';
import Icon from './ui/Icon';
import type { FilledIconName } from './ui/icons';

/** サイドバーのメニューの項目 */
export type SidebarItem = {
  /** リンク先 */
  to: string;
  label: string;
  /**
   * リンク先と完全に一致するときだけ、選んでいる印を付けるか。
   * 下の階層の画面でも印を付けるなら false（例：/admin/users/1 で「ユーザー」に印を付ける）
   */
  end?: boolean;
  /**
   * この項目の前に区切りの線を入れるか（例：機能のメニューの「管理画面」の前。17_screen_layout.md の「3.」）。
   * いちばん上の項目では無視する（上に何もないところに線を出さないため）
   */
  separatorBefore?: boolean;
  /** 名前の前に出すアイコン（選んでいるときは塗りにする。03_ui_policy.md の「4.」） */
  icon?: FilledIconName;
};

export type SidebarProps = {
  /** メニューの名前（読み上げ用。「機能メニュー」「管理メニュー」） */
  label: string;
  items: readonly SidebarItem[];
};

/** 区切りの線ごとに項目をまとめる（いちばん上の項目の separatorBefore は無視する） */
function groupBySeparator(items: readonly SidebarItem[]): SidebarItem[][] {
  const groups: SidebarItem[][] = [];
  items.forEach((item, index) => {
    if (index === 0 || item.separatorBefore) {
      groups.push([item]);
    } else {
      groups[groups.length - 1].push(item);
    }
  });
  return groups;
}

// サイドバーのメニュー（表示だけ）。どの項目を出すか、どこに区切りを入れるかは、呼び出し側が決める。
// 区切りの線は、リストを分けてその間に置く（リストの子は項目だけにするため）
export default function Sidebar({ label, items }: SidebarProps) {
  return (
    <div className="sidebar">
      <nav aria-label={label}>
        {groupBySeparator(items).map((group, groupIndex) => (
          <Fragment key={group[0].to}>
            {groupIndex > 0 && <hr className="sidebar__separator" />}
            <ul className="sidebar__list">
              {group.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      isActive ? 'sidebar__link sidebar__link--active' : 'sidebar__link'
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {item.icon && <Icon name={item.icon} filled={isActive} />}
                        {item.label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </nav>
    </div>
  );
}
