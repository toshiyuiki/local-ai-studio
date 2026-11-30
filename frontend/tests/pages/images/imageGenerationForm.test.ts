import { describe, expect, it } from 'vitest';
import {
  INITIAL_FORM,
  canAddLora,
  checkImageForm,
  copyGenerationToForm,
  formatDecimal,
  loraOptionsForRow,
  nextLoraName,
  pruneForm,
  resolveModel,
  type ImageForm,
} from '../../../src/pages/images/imageGenerationForm';
import {
  LORA_LCM,
  LORA_STYLE,
  MODEL_V15,
  MODEL_XL,
  imageGeneration,
} from '../../helpers/imageFixtures';

/** 確認に通る入力 */
function validForm(overrides: Partial<ImageForm> = {}): ImageForm {
  return { ...INITIAL_FORM, prompt: 'a cat', ...overrides };
}

/** 呼ぶたびに 1, 2, 3… を返す */
function counter() {
  let n = 0;
  return () => ++n;
}

describe('imageGenerationForm', () => {
  it('最初の値（サイズ 512×512、lcm、ステップ 4、CFG 1.5、シード空、枚数 1、LoRA なし）', () => {
    expect(INITIAL_FORM).toEqual({
      prompt: '',
      negativePrompt: '',
      model: null,
      loras: [],
      size: '512x512',
      sampler: 'lcm',
      steps: '4',
      cfg: '1.5',
      seed: '',
      batchSize: '1',
    });
  });

  describe('resolveModel', () => {
    it('選んだモデルが使えればそれ、なければ先頭（プロジェクトの image_models の並び）', () => {
      expect(resolveModel([MODEL_V15, MODEL_XL], null)).toBe(MODEL_V15);
      expect(resolveModel([MODEL_V15, MODEL_XL], MODEL_XL)).toBe(MODEL_XL);
      expect(resolveModel([MODEL_V15], MODEL_XL)).toBe(MODEL_V15);
      expect(resolveModel([], null)).toBeNull();
    });
  });

  describe('LoRA の行', () => {
    const rows = (...names: string[]) =>
      names.map((name, i) => ({ key: i + 1, name, strength: '1.0' }));

    it('追加する行は、まだ選んでいない LoRA の先頭', () => {
      expect(nextLoraName([LORA_LCM, LORA_STYLE], [])).toBe(LORA_LCM);
      expect(nextLoraName([LORA_LCM, LORA_STYLE], rows(LORA_LCM))).toBe(LORA_STYLE);
      expect(nextLoraName([LORA_LCM], rows(LORA_LCM))).toBeNull();
    });

    it('3 行まで追加できる。選んでいない LoRA がなければ追加できない', () => {
      const four = ['a', 'b', 'c', 'd'];
      expect(canAddLora(four, rows('a', 'b'))).toBe(true);
      expect(canAddLora(four, rows('a', 'b', 'c'))).toBe(false);
      expect(canAddLora([LORA_LCM], rows(LORA_LCM))).toBe(false);
    });

    it('行の選択肢は、ほかの行で選んでいる LoRA を外す（自分の行のものは残す）', () => {
      const loras = [LORA_LCM, LORA_STYLE, 'c'];
      expect(loraOptionsForRow(loras, rows(LORA_LCM, LORA_STYLE), 1)).toEqual([LORA_LCM, 'c']);
      expect(loraOptionsForRow(loras, rows(LORA_LCM, LORA_STYLE), 2)).toEqual([LORA_STYLE, 'c']);
      expect(loraOptionsForRow(loras, [], 1)).toEqual(loras);
    });
  });

  describe('checkImageForm', () => {
    it('通れば API の本文を作る（シードが空なら null）', () => {
      const result = checkImageForm(
        validForm({
          negativePrompt: 'blurry',
          loras: [{ key: 1, name: LORA_LCM, strength: '0.8' }],
          size: '512x768',
          sampler: 'euler',
          steps: '20',
          cfg: '7',
          batchSize: '3',
        }),
        MODEL_V15,
      );

      expect(result.request).toEqual({
        prompt: 'a cat',
        negative_prompt: 'blurry',
        model: MODEL_V15,
        loras: [{ name: LORA_LCM, strength: 0.8 }],
        width: 512,
        height: 768,
        sampler: 'euler',
        steps: 20,
        cfg: 7,
        seed: null,
        batch_size: 3,
      });
    });

    it('シードを入れたら数にする（0〜4294967295）', () => {
      expect(checkImageForm(validForm({ seed: '0' }), MODEL_V15).request?.seed).toBe(0);
      expect(checkImageForm(validForm({ seed: '4294967295' }), MODEL_V15).request?.seed).toBe(
        4294967295,
      );
      const over = checkImageForm(validForm({ seed: '4294967296' }), MODEL_V15);
      expect(over.request).toBeNull();
      expect(over.errors.seed).toMatch(/0〜4294967295 の整数/);
      expect(checkImageForm(validForm({ seed: '-1' }), MODEL_V15).errors.seed).not.toBeNull();
      expect(checkImageForm(validForm({ seed: '1.5' }), MODEL_V15).errors.seed).not.toBeNull();
    });

    it('プロンプトが空・空白だけ・1000 文字を超えるときは理由を返す', () => {
      expect(checkImageForm(validForm({ prompt: '' }), MODEL_V15).errors.prompt).toBe(
        'プロンプトを入力してください',
      );
      expect(checkImageForm(validForm({ prompt: '  \n' }), MODEL_V15).errors.prompt).toBe(
        'プロンプトを入力してください',
      );
      expect(checkImageForm(validForm({ prompt: 'あ'.repeat(1000) }), MODEL_V15).request).not.toBe(
        null,
      );
      expect(
        checkImageForm(validForm({ prompt: 'あ'.repeat(1001) }), MODEL_V15).errors.prompt,
      ).toBe('プロンプトは 1000 文字以内で入力してください');
      // 絵文字も1文字として数える
      expect(
        checkImageForm(validForm({ prompt: '😀'.repeat(1000) }), MODEL_V15).errors.prompt,
      ).toBe(null);
    });

    it('ネガティブプロンプトは 0〜1000 文字', () => {
      expect(checkImageForm(validForm({ negativePrompt: '' }), MODEL_V15).request).not.toBeNull();
      expect(
        checkImageForm(validForm({ negativePrompt: 'a'.repeat(1001) }), MODEL_V15).errors
          .negativePrompt,
      ).toBe('ネガティブプロンプトは 1000 文字以内で入力してください');
    });

    it('ステップは 1〜30 の整数、CFG は 1.0〜10.0', () => {
      for (const steps of ['0', '31', '4.5', '', 'abc']) {
        expect(checkImageForm(validForm({ steps }), MODEL_V15).errors.steps).toBe(
          'ステップは 1〜30 の整数で入力してください',
        );
      }
      expect(checkImageForm(validForm({ steps: '1' }), MODEL_V15).errors.steps).toBeNull();
      expect(checkImageForm(validForm({ steps: '30' }), MODEL_V15).errors.steps).toBeNull();
      for (const cfg of ['0.9', '10.1', '']) {
        expect(checkImageForm(validForm({ cfg }), MODEL_V15).errors.cfg).toBe(
          'CFG は 1.0〜10.0 の数値で入力してください',
        );
      }
      expect(checkImageForm(validForm({ cfg: '1.0' }), MODEL_V15).errors.cfg).toBeNull();
      expect(checkImageForm(validForm({ cfg: '10' }), MODEL_V15).errors.cfg).toBeNull();
    });

    it('LoRA の強さは −2.0〜2.0。同じ LoRA を2回選ぶと、後の行に理由を返す', () => {
      const result = checkImageForm(
        validForm({
          loras: [
            { key: 1, name: LORA_LCM, strength: '-2' },
            { key: 2, name: LORA_LCM, strength: '2.1' },
            { key: 3, name: LORA_STYLE, strength: '' },
          ],
        }),
        MODEL_V15,
      );

      expect(result.request).toBeNull();
      expect(result.errors.loras).toEqual({
        1: { name: null, strength: null },
        2: {
          name: '同じ LoRA を2回選ぶことはできません',
          strength: '強さは -2.0〜2.0 の数値で入力してください',
        },
        3: { name: null, strength: '強さは -2.0〜2.0 の数値で入力してください' },
      });
    });
  });

  describe('pruneForm', () => {
    it('選択肢から消えた LoRA の行を外し、消えたモデルの選択をやめる', () => {
      const form = validForm({
        model: MODEL_XL,
        loras: [
          { key: 1, name: LORA_LCM, strength: '1.0' },
          { key: 2, name: LORA_STYLE, strength: '0.5' },
        ],
      });

      expect(pruneForm(form, [MODEL_V15], [LORA_STYLE])).toEqual({
        ...form,
        model: null,
        loras: [{ key: 2, name: LORA_STYLE, strength: '0.5' }],
      });
    });

    it('変わらなければ同じ値を返す', () => {
      const form = validForm({ model: MODEL_V15 });
      expect(pruneForm(form, [MODEL_V15], [])).toBe(form);
    });
  });

  describe('copyGenerationToForm', () => {
    it('生成の設定を入力に写す（シードも写す）', () => {
      const generation = imageGeneration({
        model: MODEL_XL,
        loras: [{ name: LORA_STYLE, strength: 0.75 }],
        width: 768,
        height: 512,
        sampler: 'euler',
        steps: 20,
        cfg: 7,
        seed: 123,
        batch_size: 2,
      });

      const copied = copyGenerationToForm(
        generation,
        INITIAL_FORM,
        [MODEL_V15, MODEL_XL],
        [LORA_LCM, LORA_STYLE],
        counter(),
      );

      expect(copied).toEqual({
        form: {
          prompt: generation.prompt,
          negativePrompt: generation.negative_prompt,
          model: MODEL_XL,
          loras: [{ key: 1, name: LORA_STYLE, strength: '0.75' }],
          size: '768x512',
          sampler: 'euler',
          steps: '20',
          cfg: '7.0',
          seed: '123',
          batchSize: '2',
        },
        skipped: false,
      });
    });

    it('使えないモデル・LoRA は写さない（モデルは今の選択のまま）', () => {
      const generation = imageGeneration({
        model: MODEL_XL,
        loras: [
          { name: LORA_LCM, strength: 1 },
          { name: LORA_STYLE, strength: 0.5 },
        ],
      });
      const current = validForm({ model: MODEL_V15 });

      const copied = copyGenerationToForm(generation, current, [MODEL_V15], [LORA_LCM], counter());

      expect(copied.skipped).toBe(true);
      expect(copied.form.model).toBe(MODEL_V15);
      expect(copied.form.loras).toEqual([{ key: 1, name: LORA_LCM, strength: '1.0' }]);
    });
  });

  it('formatDecimal は整数でも小数第1位まで出す', () => {
    expect(formatDecimal(1)).toBe('1.0');
    expect(formatDecimal(1.5)).toBe('1.5');
    expect(formatDecimal(-0.25)).toBe('-0.25');
  });
});
