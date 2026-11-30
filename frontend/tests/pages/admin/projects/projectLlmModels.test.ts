import { describe, expect, it } from 'vitest';
import { toLlmModelOptions } from '../../../../src/pages/admin/projects/projectLlmModels';

describe('toLlmModelOptions', () => {
  it('Ollama の LLM と許可している LLM を合わせて名前の順に並べ、Ollama にないものに印を付ける', () => {
    expect(
      toLlmModelOptions(['qwen2.5:0.5b', 'gemma3:270m'], ['removed:1b', 'qwen2.5:0.5b']),
    ).toEqual([
      { name: 'gemma3:270m', missing: false },
      { name: 'qwen2.5:0.5b', missing: false },
      { name: 'removed:1b', missing: true },
    ]);
  });

  it('Ollama の一覧がないとき（null）は、許可している LLM だけを並べ、印は付けない', () => {
    expect(toLlmModelOptions(null, ['qwen2.5:0.5b', 'gemma3:270m'])).toEqual([
      { name: 'gemma3:270m', missing: false },
      { name: 'qwen2.5:0.5b', missing: false },
    ]);
  });
});
