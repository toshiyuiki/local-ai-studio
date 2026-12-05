import { useEffect, useRef } from 'react';
import Button from '../../components/ui/Button';
import Form from '../../components/ui/Form';
import Message from '../../components/ui/Message';
import ReloadableError from '../../components/ui/ReloadableError';
import SelectField from '../../components/ui/SelectField';
import TextAreaField from '../../components/ui/TextAreaField';
import TextField from '../../components/ui/TextField';
import type { TenthsRange, VoiceForm, VoiceFormErrors, VoiceFormField } from './voiceForm';

/** 声・スタイルの選択欄の状態（声の一覧の読み込みの結果） */
export type VoiceSelectState =
  | { kind: 'loading' }
  | { kind: 'empty'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; voiceOptions: readonly string[]; styleOptions: readonly string[] };

/** 数値の入力欄の範囲と、項目の下に出す説明 */
export type TenthsFieldInfo = TenthsRange & { note: string };

export type VoiceFormViewProps = {
  /** 入力欄の上に出す送信のエラー（なければ null） */
  sendError: string | null;
  values: VoiceForm;
  /** 文章の文字数（「12 / 300」） */
  textLength: string;
  /** 文章の入力欄の説明（改行の扱い） */
  textNote: string;
  /** 項目の近くに出す確認の理由 */
  errors: VoiceFormErrors;
  /** 声・スタイルの選択欄の状態 */
  voiceSelect: VoiceSelectState;
  /** 速さ・スタイルの強さ・声の高さの範囲と説明 */
  numbers: { speed: TenthsFieldInfo; styleWeight: TenthsFieldInfo; pitch: TenthsFieldInfo };
  /** 数値の入力欄の刻み */
  step: number;
  /** 目安の文言 */
  hint: string;
  /** 「生成する」を押せるか（送っている間・声の一覧を読めていない間は押せない） */
  canSubmit: boolean;
  /** 入力欄までスクロールする合図（値が変わるたびにスクロールする。0 ならしない） */
  scrollRequest: number;
  onFieldChange: (field: Exclude<VoiceFormField, 'voice'>, value: string) => void;
  /** 声を変えたとき（スタイルの選び直しは Presenter で行う） */
  onVoiceChange: (voice: string) => void;
  /** 声の一覧の「再読み込み」 */
  onReloadVoices: () => void;
  onSubmit: () => void;
};

/** 名前の一覧を選択肢にする */
function toOptions(names: readonly string[]) {
  return names.map((name) => ({ value: name, label: name }));
}

const LOADING_OPTIONS = [{ value: '', label: '読み込み中…' }];

/** 声・スタイルの選択欄（読み込み中・声がない・エラーの表示を含む） */
function VoiceSelects(props: VoiceFormViewProps) {
  const { voiceSelect, values, errors } = props;
  switch (voiceSelect.kind) {
    case 'loading':
      return (
        <div className="voice-form__row">
          <SelectField label="声" name="voice" options={LOADING_OPTIONS} value="" disabled />
          <SelectField label="スタイル" name="style" options={LOADING_OPTIONS} value="" disabled />
        </div>
      );
    case 'empty':
      return <Message kind="error">{voiceSelect.message}</Message>;
    case 'error':
      return (
        <ReloadableError
          className="voice-form__voices-error"
          message={voiceSelect.message}
          onReload={props.onReloadVoices}
        />
      );
    case 'ready':
      return (
        <div className="voice-form__row">
          <SelectField
            label="声"
            name="voice"
            options={toOptions(voiceSelect.voiceOptions)}
            value={values.voice}
            error={errors.voice}
            onChange={(e) => props.onVoiceChange(e.target.value)}
          />
          <SelectField
            label="スタイル"
            name="style"
            options={toOptions(voiceSelect.styleOptions)}
            value={values.style}
            error={errors.style}
            onChange={(e) => props.onFieldChange('style', e.target.value)}
          />
        </div>
      );
  }
}

/** 小数第 1 位までの数の入力欄と、その下の説明 */
function TenthsField({
  label,
  name,
  field,
  info,
  props,
}: {
  label: string;
  name: string;
  field: 'speed' | 'styleWeight' | 'pitch';
  info: TenthsFieldInfo;
  props: VoiceFormViewProps;
}) {
  return (
    <div className="voice-form__number">
      <TextField
        label={label}
        name={name}
        type="number"
        step={props.step}
        min={info.min}
        max={info.max}
        value={props.values[field]}
        error={props.errors[field]}
        onChange={(e) => props.onFieldChange(field, e.target.value)}
      />
      <p className="form-note">{info.note}</p>
    </div>
  );
}

// ボイスの入力欄の表示（1A_screen_voice.md の「3.」の「入力欄」「声の一覧」）
export default function VoiceFormView(props: VoiceFormViewProps) {
  // 「同じ設定で入力」のときに、入力欄までスクロールする（表示のための DOM の操作）
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.scrollRequest > 0) {
      sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [props.scrollRequest]);

  const { values, errors, numbers } = props;

  return (
    <section ref={sectionRef} className="voice-form" aria-label="入力">
      <Form onSubmit={() => props.canSubmit && props.onSubmit()}>
        {props.sendError && <Message kind="error">{props.sendError}</Message>}
        <TextAreaField
          label="文章"
          name="text"
          rows={3}
          value={values.text}
          error={errors.text}
          onChange={(e) => props.onFieldChange('text', e.target.value)}
        />
        <div className="voice-form__text-info">
          <p className="form-note">{props.textNote}</p>
          <span className="voice-form__length">{props.textLength}</span>
        </div>
        <VoiceSelects {...props} />
        <div className="voice-form__row">
          <TenthsField label="速さ" name="speed" field="speed" info={numbers.speed} props={props} />
          <TenthsField
            label="スタイルの強さ"
            name="style_weight"
            field="styleWeight"
            info={numbers.styleWeight}
            props={props}
          />
          <TenthsField
            label="声の高さ"
            name="pitch"
            field="pitch"
            info={numbers.pitch}
            props={props}
          />
        </div>
        <p className="form-note">{props.hint}</p>
        <div className="voice-form__actions">
          <Button type="submit" variant="primary" disabled={!props.canSubmit}>
            生成する
          </Button>
        </div>
      </Form>
    </section>
  );
}
