import Message, { type MessageKind } from './Message';

export type OptionalMessageProps = {
  /** 出すメッセージ（種類と文言）。null のときは何も出さない */
  message: { kind: MessageKind; text: string } | null;
};

// フォーム・区画の上に出すメッセージ（保存の結果など）。ないときは何も出さない
export default function OptionalMessage({ message }: OptionalMessageProps) {
  if (!message) return null;
  return <Message kind={message.kind}>{message.text}</Message>;
}
