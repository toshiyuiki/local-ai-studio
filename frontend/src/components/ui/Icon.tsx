import type { CSSProperties } from 'react';
import { classNames } from './classNames';
import { ICONS, type FilledIconName, type IconName } from './icons';

export type IconProps = (
  | {
      /** アイコンの名前（icons.ts に足したもの） */
      name: IconName;
      filled?: false;
    }
  | {
      /** 塗りの SVG もあるアイコンの名前 */
      name: FilledIconName;
      /** 塗りのアイコンにするか（選んでいるメニューの項目など） */
      filled?: boolean;
    }
) & {
  className?: string;
};

// アイコン（06_frontend_architecture.md の「8.」の「アイコン」）。
// SVG の形を CSS の mask-image で付け、色は周りの文字の色（currentColor）にする。
// 読み上げない（aria-hidden）。読み上げ名は、アイコンを入れたボタン・リンクの文字か aria-label で付ける
export default function Icon({ name, filled = false, className }: IconProps) {
  const source: { outline: string; fill?: string } = ICONS[name];
  // 塗りの SVG は型で必ずある（FilledIconName）。念のため、なければ線を使う
  const url = (filled && source.fill) || source.outline;
  const style = { '--icon-url': `url("${url}")` } as CSSProperties;
  return (
    <span
      aria-hidden="true"
      className={classNames('icon', className)}
      data-icon={name}
      style={style}
    />
  );
}
