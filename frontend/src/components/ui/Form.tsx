import type { FormEvent, FormHTMLAttributes } from 'react';

export type FormProps = Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit'> & {
  /** 送信したときに呼ぶ（画面の読み込み直しはしない） */
  onSubmit: () => void;
};

// 共通のフォーム。送信で画面を読み込み直さないようにし、onSubmit を呼ぶ。
// 入力の確認は画面で行うため、ブラウザの確認はしない（noValidate）。ほかの props は form にそのまま渡す
export default function Form({ onSubmit, ...props }: FormProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return <form noValidate {...props} onSubmit={handleSubmit} />;
}
