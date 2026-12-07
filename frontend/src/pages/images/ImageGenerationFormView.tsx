import { useEffect, useRef } from 'react';
import Button from '../../components/ui/Button';
import Form from '../../components/ui/Form';
import Message from '../../components/ui/Message';
import SelectField, { type SelectOption } from '../../components/ui/SelectField';
import TextAreaField from '../../components/ui/TextAreaField';
import TextField from '../../components/ui/TextField';
import type { ImageFormErrors, ImageFormField, ImageFormRanges } from './imageGenerationForm';

/** LoRA の1行の表示 */
export type LoraRowView = {
  /** 行を区別する値 */
  id: number;
  name: string;
  /** 名前の選択肢（ほかの行で選んでいる LoRA を外したもの） */
  options: readonly string[];
  strength: string;
  /** 名前の近くに出すエラー（同じ LoRA を2回選んだとき） */
  nameError: string | null;
  /** 強さの近くに出すエラー */
  strengthError: string | null;
};

/** 入力欄の値（モデルは使うモデル。LoRA は loras で渡す） */
export type ImageFormValues = {
  prompt: string;
  negativePrompt: string;
  model: string;
  size: string;
  sampler: string;
  steps: string;
  cfg: string;
  seed: string;
  batchSize: string;
};

export type ImageGenerationFormViewProps = {
  /** 入力欄の上に出すお知らせ（「使えなくなったモデル・LoRA は入力していません」。なければ null） */
  notice: string | null;
  /** 入力欄の上に出す送信のエラー（なければ null） */
  sendError: string | null;
  values: ImageFormValues;
  loras: readonly LoraRowView[];
  /** モデルの選択肢（プロジェクトの image_models） */
  modelOptions: readonly string[];
  sizeOptions: readonly SelectOption[];
  samplerOptions: readonly SelectOption[];
  batchSizeOptions: readonly SelectOption[];
  /** 「LoRA を追加」を出すか（使える LoRA があるとき） */
  showAddLora: boolean;
  /** 「LoRA を追加」を押せるか（3 行まで） */
  canAddLora: boolean;
  /** 項目の近くに出す確認の理由（LoRA の行の分は loras に入れる） */
  errors: Omit<ImageFormErrors, 'loras'>;
  /** 数値の入力欄（LoRA の強さ・ステップ・CFG）の範囲 */
  ranges: ImageFormRanges;
  /** 目安の文言 */
  hint: string;
  /** 送っている間か（「生成する」を押せなくする） */
  submitting: boolean;
  /** 入力欄までスクロールする合図（値が変わるたびにスクロールする。0 ならしない） */
  scrollRequest: number;
  onFieldChange: (field: ImageFormField, value: string) => void;
  onLoraAdd: () => void;
  onLoraNameChange: (id: number, name: string) => void;
  onLoraStrengthChange: (id: number, strength: string) => void;
  onLoraRemove: (id: number) => void;
  onSubmit: () => void;
};

/** 名前の配列を選択肢にする */
function toOptions(names: readonly string[]): SelectOption[] {
  return names.map((name) => ({ value: name, label: name }));
}

// 画像生成の入力欄の表示（14_screen_image.md の「3.」の「入力欄」）
export default function ImageGenerationFormView(props: ImageGenerationFormViewProps) {
  // 「同じ設定で入力」のときに、入力欄までスクロールする（表示のための DOM の操作）
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.scrollRequest > 0) {
      sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [props.scrollRequest]);

  const { values, errors } = props;
  const change = (field: ImageFormField) => (value: string) => props.onFieldChange(field, value);

  return (
    <section ref={sectionRef} className="generation-form" aria-label="入力">
      <Form onSubmit={() => !props.submitting && props.onSubmit()}>
        {props.notice && <Message kind="info">{props.notice}</Message>}
        {props.sendError && <Message kind="error">{props.sendError}</Message>}
        <TextAreaField
          label="プロンプト"
          name="prompt"
          rows={3}
          value={values.prompt}
          error={errors.prompt}
          onChange={(e) => change('prompt')(e.target.value)}
        />
        <TextAreaField
          label="ネガティブプロンプト"
          name="negative_prompt"
          rows={2}
          value={values.negativePrompt}
          error={errors.negativePrompt}
          onChange={(e) => change('negativePrompt')(e.target.value)}
        />
        <SelectField
          label="モデル"
          name="model"
          options={toOptions(props.modelOptions)}
          value={values.model}
          onChange={(e) => change('model')(e.target.value)}
        />
        {props.loras.map((row, index) => (
          <div key={row.id} className="generation-form__row image-form__lora">
            <SelectField
              label={`LoRA ${index + 1}`}
              options={toOptions(row.options)}
              value={row.name}
              error={row.nameError}
              onChange={(e) => props.onLoraNameChange(row.id, e.target.value)}
            />
            <TextField
              label={`LoRA ${index + 1} の強さ`}
              type="number"
              step={0.1}
              min={props.ranges.loraStrength.min}
              max={props.ranges.loraStrength.max}
              value={row.strength}
              error={row.strengthError}
              onChange={(e) => props.onLoraStrengthChange(row.id, e.target.value)}
            />
            <Button
              onClick={() => props.onLoraRemove(row.id)}
              aria-label={`LoRA ${index + 1} を外す`}
            >
              外す
            </Button>
          </div>
        ))}
        {props.showAddLora && (
          <div>
            <Button onClick={props.onLoraAdd} disabled={!props.canAddLora} icon="add">
              LoRA を追加
            </Button>
          </div>
        )}
        <div className="generation-form__row">
          <SelectField
            label="サイズ"
            name="size"
            options={props.sizeOptions}
            value={values.size}
            onChange={(e) => change('size')(e.target.value)}
          />
          <SelectField
            label="サンプラー"
            name="sampler"
            options={props.samplerOptions}
            value={values.sampler}
            onChange={(e) => change('sampler')(e.target.value)}
          />
        </div>
        <div className="generation-form__row">
          <TextField
            label="ステップ"
            name="steps"
            type="number"
            step={1}
            min={props.ranges.steps.min}
            max={props.ranges.steps.max}
            value={values.steps}
            error={errors.steps}
            onChange={(e) => change('steps')(e.target.value)}
          />
          <TextField
            label="CFG"
            name="cfg"
            type="number"
            step={0.1}
            min={props.ranges.cfg.min}
            max={props.ranges.cfg.max}
            value={values.cfg}
            error={errors.cfg}
            onChange={(e) => change('cfg')(e.target.value)}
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
          <SelectField
            label="枚数"
            name="batch_size"
            options={props.batchSizeOptions}
            value={values.batchSize}
            onChange={(e) => change('batchSize')(e.target.value)}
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
