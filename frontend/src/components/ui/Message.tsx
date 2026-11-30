import type { HTMLAttributes } from 'react';
import { classNames } from './classNames';
import Icon from './Icon';
import type { IconName } from './icons';

export type MessageKind = 'error' | 'info' | 'success';

export type MessageProps = HTMLAttributes<HTMLParagraphElement> & {
  /** メッセージの種類（error：エラー、info：お知らせ、success：成功） */
  kind: MessageKind;
};

const CLASS_NAMES: Record<MessageKind, string> = {
  error: 'message--error',
  info: 'message--info',
  success: 'message--success',
};

/** 文言の前に出すアイコン（03_ui_policy.md の「4.」の「アイコン」） */
const ICON_NAMES: Record<MessageKind, IconName> = {
  error: 'error',
  info: 'info',
  success: 'check_circle',
};

// エラー・お知らせ・成功のメッセージ。エラーは role="alert"、それ以外は role="status" で読み上げる。
// 文言の前にアイコンを出す（読み上げない）
export default function Message({ kind, className, children, ...props }: MessageProps) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={classNames('message', CLASS_NAMES[kind], className)}
      {...props}
    >
      <Icon name={ICON_NAMES[kind]} className="message__icon" />
      <span className="message__text">{children}</span>
    </p>
  );
}
