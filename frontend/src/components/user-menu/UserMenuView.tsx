import { useId } from 'react';
import type { ThemePreference } from '../../services/theme/themePreference';
import type { IconName } from '../ui/icons';
import { useDropdown } from '../ui/useDropdown';
import Icon from '../ui/Icon';

export type UserMenuViewProps = {
  /** ログイン中のユーザーの表示名 */
  displayName: string;
  /** 表示名の頭文字（丸いアイコンに出す） */
  initial: string;
  /** 管理者か（「管理者」の表示と、「管理画面」のメニューを出す） */
  isAdmin: boolean;
  onAdmin: () => void;
  /** 自分の利用状況へ移る */
  onUsage: () => void;
  onPasswordChange: () => void;
  /** テーマの選択肢（並べる順。OS に合わせる・暗い・明るい） */
  themeOptions: readonly { value: ThemePreference; label: string }[];
  /** 今のテーマの選択 */
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onLogout: () => void;
};

/** テーマの項目のアイコン（03_ui_policy.md の「4.」の「アイコン」） */
const THEME_ICONS: Record<ThemePreference, IconName> = {
  system: 'brightness_auto',
  dark: 'dark_mode',
  light: 'light_mode',
};

// ヘッダーのユーザーメニューの表示（表示名を押すと開く）
// メニューの開閉は表示だけに関わる状態なので、View の中に持つ。
// ボタンは頭文字の丸いアイコン・表示名・（管理者なら）「管理者」・開く印を並べる（17_screen_layout.md の「5.」）。
// 頭文字のアイコンと開く印は見た目のためだけなので読み上げない（ボタンの読み上げ名は「表示名 管理者」のまま）
// テーマは「パスワードの変更」と「ログアウト」の間に、区切りの線と見出し「テーマ」を付けて並べる（17_screen_layout.md の「5.」）
export default function UserMenuView(props: UserMenuViewProps) {
  const { open, containerRef, toggle, select } = useDropdown();
  const menuId = useId();

  return (
    <div className="header__user-menu user-menu" data-testid="user-menu" ref={containerRef}>
      <button
        type="button"
        className="header-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
      >
        <span className="user-menu__avatar" aria-hidden="true">
          {props.initial}
        </span>
        <span className="user-menu__name">{props.displayName}</span>
        {props.isAdmin && <span className="user-menu__badge">管理者</span>}
        {/* 開く印（開いている間は上向き） */}
        <Icon
          name={open ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}
          className="header-menu-button__caret"
        />
      </button>
      {open && (
        <ul id={menuId} className="user-menu__list" role="menu" aria-label="ユーザーメニュー">
          {props.isAdmin && (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="user-menu__item"
                onClick={() => select(props.onAdmin)}
              >
                管理画面
              </button>
            </li>
          )}
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className="user-menu__item"
              onClick={() => select(props.onUsage)}
            >
              利用状況
            </button>
          </li>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className="user-menu__item"
              onClick={() => select(props.onPasswordChange)}
            >
              パスワードの変更
            </button>
          </li>
          <li role="separator" className="user-menu__separator" />
          <li role="group" aria-label="テーマ">
            {/* 見出しは見た目のため（読み上げは group の名前「テーマ」） */}
            <div className="user-menu__heading" aria-hidden="true">
              テーマ
            </div>
            {props.themeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={option.value === props.theme}
                className="user-menu__item"
                onClick={() => select(() => props.onThemeChange(option.value))}
              >
                <Icon name={THEME_ICONS[option.value]} />
                <span className="user-menu__label">{option.label}</span>
                <span className="user-menu__check">
                  {option.value === props.theme && <Icon name="check" />}
                </span>
              </button>
            ))}
          </li>
          <li role="separator" className="user-menu__separator" />
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className="user-menu__item"
              onClick={() => select(props.onLogout)}
            >
              ログアウト
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
