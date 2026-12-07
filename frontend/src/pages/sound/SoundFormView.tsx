import { useEffect, useId, useRef } from 'react';
import Button from '../../components/ui/Button';
import Form from '../../components/ui/Form';
import Icon from '../../components/ui/Icon';
import Message from '../../components/ui/Message';
import TextAreaField from '../../components/ui/TextAreaField';
import TextField from '../../components/ui/TextField';
import type { NumberRange, SoundFormErrors, SoundFormField } from './soundForm';

/** 入力欄の値 */
export type SoundFormValues = {
  prompt: string;
  negativePrompt: string;
  seconds: string;
  steps: string;
  seed: string;
};

export type SoundFormViewProps = {
  /** 入力欄の上に出す送信のエラー（なければ null） */
  sendError: string | null;
  values: SoundFormValues;
  /** 「作りたい音」の例（押すと入力欄に写す） */
  examples: readonly string[];
  /** 日本語の文字があるときに、その欄の下に出す注意（なければ null） */
  warnings: { prompt: string | null; negativePrompt: string | null };
  /** 項目の近くに出す確認の理由 */
  errors: SoundFormErrors;
  /** 長さ（秒）の入力欄の範囲と刻み */
  secondsRange: NumberRange;
  /** ステップの入力欄の範囲と刻み */
  stepsRange: NumberRange;
  /** 目安の文言 */
  hint: string;
  /** 送っている間か（「生成する」を押せなくする） */
  submitting: boolean;
  /** 入力欄までスクロールする合図（値が変わるたびにスクロールする。0 ならしない） */
  scrollRequest: number;
  onFieldChange: (field: SoundFormField, value: string) => void;
  onExampleSelect: (example: string) => void;
  onSubmit: () => void;
};

/** 日本語の注意（入力欄の下に出す。読み上げのために入力欄の aria-describedby から指す） */
function JapaneseWarning({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="form-note sound-form__warning">
      <Icon name="warning" />
      {text}
    </p>
  );
}

// 効果音の入力欄の表示（19_screen_sound.md の「3.」の「入力欄」）
export default function SoundFormView(props: SoundFormViewProps) {
  // 「同じ設定で入力」のときに、入力欄までスクロールする（表示のための DOM の操作）
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.scrollRequest > 0) {
      sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [props.scrollRequest]);

  const promptWarningId = useId();
  const negativeWarningId = useId();
  const { values, errors, warnings } = props;
  const change = (field: SoundFormField) => (value: string) => props.onFieldChange(field, value);

  return (
    <section ref={sectionRef} className="generation-form" aria-label="入力">
      <Form onSubmit={() => !props.submitting && props.onSubmit()}>
        {props.sendError && <Message kind="error">{props.sendError}</Message>}
        <TextAreaField
          label="作りたい音（英語）"
          name="prompt"
          rows={3}
          value={values.prompt}
          error={errors.prompt}
          aria-describedby={warnings.prompt ? promptWarningId : undefined}
          onChange={(e) => change('prompt')(e.target.value)}
        />
        <div className="sound-form__examples">
          <span className="form-note">例：</span>
          {props.examples.map((example) => (
            <Button
              key={example}
              variant="ghost"
              className="sound-form__example"
              onClick={() => props.onExampleSelect(example)}
            >
              {example}
            </Button>
          ))}
        </div>
        {warnings.prompt && <JapaneseWarning id={promptWarningId} text={warnings.prompt} />}
        <TextField
          label="除きたい音（英語）"
          name="negative_prompt"
          value={values.negativePrompt}
          error={errors.negativePrompt}
          aria-describedby={warnings.negativePrompt ? negativeWarningId : undefined}
          onChange={(e) => change('negativePrompt')(e.target.value)}
        />
        {warnings.negativePrompt && (
          <JapaneseWarning id={negativeWarningId} text={warnings.negativePrompt} />
        )}
        <div className="generation-form__row">
          <TextField
            label="長さ（秒）"
            name="seconds"
            type="number"
            step={props.secondsRange.step}
            min={props.secondsRange.min}
            max={props.secondsRange.max}
            value={values.seconds}
            error={errors.seconds}
            onChange={(e) => change('seconds')(e.target.value)}
          />
          <TextField
            label="ステップ"
            name="steps"
            type="number"
            step={props.stepsRange.step}
            min={props.stepsRange.min}
            max={props.stepsRange.max}
            value={values.steps}
            error={errors.steps}
            onChange={(e) => change('steps')(e.target.value)}
          />
          <TextField
            label="シード"
            name="seed"
            type="number"
            step={1}
            min={0}
            placeholder="空なら毎回変わります"
            value={values.seed}
            error={errors.seed}
            onChange={(e) => change('seed')(e.target.value)}
          />
        </div>
        <p className="form-note">{props.hint}</p>
        <div className="generation-form__actions">
          <Button type="submit" variant="primary" disabled={props.submitting}>
            生成する
          </Button>
        </div>
      </Form>
    </section>
  );
}
