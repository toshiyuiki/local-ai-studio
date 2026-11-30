import { classNames } from './classNames';

type Props = {
  /** ラベルを付ける入力欄の ID */
  htmlFor: string;
  /** ラベルの文言 */
  label: string;
  /** 画面に出さず、読み上げにだけ残すか（visually-hidden） */
  visuallyHidden?: boolean;
};

// 入力欄のラベル（SelectField・TextAreaField の hideLabel。17_screen_layout.md の「11.」）
export default function FieldLabel({ htmlFor, label, visuallyHidden = false }: Props) {
  return (
    <label
      className={classNames('form-field__label', visuallyHidden && 'visually-hidden')}
      htmlFor={htmlFor}
    >
      {label}
    </label>
  );
}
