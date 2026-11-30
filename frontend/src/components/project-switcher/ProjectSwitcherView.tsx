import { useId } from 'react';
import { useDropdown } from '../ui/useDropdown';
import Icon from '../ui/Icon';

/** 一覧のプロジェクト */
export type ProjectSwitcherItem = {
  id: number;
  name: string;
  /** 選んでいるプロジェクトか（印（check のアイコン）を付ける） */
  selected: boolean;
};

export type ProjectSwitcherViewProps = {
  /** ボタンの文言（選んでいるプロジェクトの名前、「プロジェクトを選択」「プロジェクトがありません」） */
  label: string;
  /** 押せないか（参加しているプロジェクトがないとき） */
  disabled: boolean;
  /** 参加しているプロジェクト（名前の順） */
  items: readonly ProjectSwitcherItem[];
  onSelect: (projectId: number) => void;
};

// ヘッダーのプロジェクトの切り替えの表示（押すと一覧が開く）
// 開閉の操作はユーザーメニューと同じ（外を押す・Esc キー・選ぶと閉じる）。
// ボタンはフォルダのアイコン・「プロジェクト」の小さい文字・名前・開く印を並べる（17_screen_layout.md の「5.」）。
// 「プロジェクト」とアイコンは見た目のためだけなので読み上げない（ボタンの読み上げ名はプロジェクトの名前のまま）
export default function ProjectSwitcherView(props: ProjectSwitcherViewProps) {
  const { open, containerRef, toggle, select } = useDropdown();
  const menuId = useId();
  const isOpen = open && !props.disabled;

  return (
    <div className="project-switcher" data-testid="project-switcher" ref={containerRef}>
      <button
        type="button"
        className="header-menu-button project-switcher__button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        disabled={props.disabled}
        onClick={toggle}
      >
        <Icon name="folder_open" className="header-menu-button__icon" />
        {/* 「プロジェクト」の小さい文字の下に名前 */}
        <span className="project-switcher__text">
          <span className="project-switcher__caption" aria-hidden="true">
            プロジェクト
          </span>
          <span className="project-switcher__name">{props.label}</span>
        </span>
        {/* 押せないときは開く印を出さない。開いている間は上向き */}
        {!props.disabled && (
          <Icon
            name={isOpen ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}
            className="header-menu-button__caret"
          />
        )}
      </button>
      {isOpen && (
        <ul id={menuId} className="project-switcher__list" role="menu" aria-label="プロジェクト">
          {props.items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={item.selected}
                className="project-switcher__item"
                onClick={() => select(() => props.onSelect(item.id))}
              >
                <span className="project-switcher__check">
                  {item.selected && <Icon name="check" />}
                </span>
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
