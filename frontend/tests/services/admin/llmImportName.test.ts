import { describe, expect, it } from 'vitest';
import {
  MODEL_NAME_RULE_MESSAGE,
  MODEL_NAME_TOO_LONG_MESSAGE,
  suggestModelName,
  validateImportModelName,
} from '../../../src/services/admin/llmImportName';

describe('suggestModelName', () => {
  it.each([
    ['SmolLM2-360M-Instruct-Q4_K_M.gguf', 'smollm2-360m-instruct-q4_k_m'],
    ['qwen2.5-0.5b-instruct-q4_k_m.GGUF', 'qwen2.5-0.5b-instruct-q4_k_m'],
    ['My Model (日本語).gguf', 'my-model------'],
    ['_.-model.gguf', 'model'],
    ['日本語.gguf', 'model'],
    ['.gguf', 'model'],
  ])('%s → %s', (fileName, expected) => {
    expect(suggestModelName(fileName)).toBe(expected);
  });

  it('「:latest」を付けても 200 文字に収まるよう、193 文字までにする', () => {
    const name = suggestModelName(`${'a'.repeat(300)}.gguf`);

    expect(name).toBe('a'.repeat(193));
    expect(validateImportModelName(name)).toBeUndefined();
  });
});

describe('validateImportModelName', () => {
  it.each(['qwen', 'qwen2.5-0.5b_q4', 'qwen-ja:q4', '0model:v1.0'])('%s は使える', (name) => {
    expect(validateImportModelName(name)).toBeUndefined();
  });

  it.each(['', 'Qwen', 'qwen 0.5b', '-qwen', 'qwen:', 'qwen:a:b', 'hf.co/user/model', '日本語'])(
    '「%s」は使えない',
    (name) => {
      expect(validateImportModelName(name)).toBe(MODEL_NAME_RULE_MESSAGE);
    },
  );

  it('タグを付けたあとに 200 文字を超えると、長すぎる', () => {
    expect(validateImportModelName('a'.repeat(194))).toBe(MODEL_NAME_TOO_LONG_MESSAGE);
    expect(validateImportModelName('a'.repeat(193))).toBeUndefined();
    expect(validateImportModelName(`${'a'.repeat(191)}:abcdefghi`)).toBe(
      MODEL_NAME_TOO_LONG_MESSAGE,
    );
  });
});
