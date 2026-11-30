import type { ButtonHTMLAttributes } from 'react';
import { classNames } from './classNames';
import Icon from './Icon';
import type { IconName } from './icons';

/** 見た目の種類（03_ui_policy.md の「4.」の「形・影・ぼかし」） */
export type ButtonVariant = 'primary' | 'default' | 'ghost' | 'danger';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** 見た目の種類（primary：主ボタン、default：通常のボタン、ghost：控えめなボタン（キャンセルなど）、danger：削除のボタン） */
  variant?: ButtonVariant;
  /** 文言の前に出すアイコン（読み上げない。03_ui_policy.md の「4.」の「アイコン」） */
  icon?: IconName;
};

const VARIANT_CLASS_NAMES: Record<ButtonVariant, string | null> = {
  primary: 'button--primary',
  default: null,
  ghost: 'button--ghost',
  danger: 'button--danger',
};

// 共通のボタン。type を指定しなければ "button"（フォームの中で意図せず送信しないため）
export default function Button({
  variant = 'default',
  type = 'button',
  icon,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={classNames('button', VARIANT_CLASS_NAMES[variant], className)}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
