import { describe, expect, it } from 'vitest';
import {
  INITIAL_FORM,
  SECONDS_RANGE,
  SOUND_PROMPT_EXAMPLES,
  checkSoundForm,
  containsJapanese,
  copyGenerationToForm,
  formatSeconds,
  type SoundForm,
} from '../../../src/pages/sound/soundForm';
import { soundGeneration } from '../../helpers/soundFixtures';

function formWith(overrides: Partial<SoundForm>): SoundForm {
  return { ...INITIAL_FORM, prompt: 'footsteps walking on gravel', ...overrides };
}

describe('sound/soundForm', () => {
  it('最初の値は、長さ 0.5 秒・ステップ 25・シードは空', () => {
    expect(INITIAL_FORM).toEqual({
      prompt: '',
      negativePrompt: '',
      seconds: '0.5',
      steps: '25',
      seed: '',
    });
  });

  it('長さの入力欄は 0.1〜10 秒・0.1 刻み', () => {
    expect(SECONDS_RANGE).toEqual({ min: 0.1, max: 10, step: 0.1 });
  });

  it('長さは小数第 1 位まで出す', () => {
    expect(formatSeconds(0.5)).toBe('0.5');
    expect(formatSeconds(3)).toBe('3.0');
    expect(formatSeconds(10)).toBe('10.0');
  });

  it('例は 6 つ', () => {
    expect(SOUND_PROMPT_EXAMPLES).toHaveLength(6);
    expect(SOUND_PROMPT_EXAMPLES[0]).toBe('three knocks on a wooden door');
  });

  describe('入力の確認', () => {
    it('通れば本文を作る（シードが空なら null）', () => {
      expect(checkSoundForm(formWith({ negativePrompt: 'music', seconds: '10' }))).toEqual({
        errors: { prompt: null, negativePrompt: null, seconds: null, steps: null, seed: null },
        request: {
          prompt: 'footsteps walking on gravel',
          negative_prompt: 'music',
          seconds: 10,
          steps: 25,
          seed: null,
        },
      });
    });

    it.each([
      ['0.5', 0.5],
      ['0.1', 0.1],
      ['0.3', 0.3],
      [' 2.5 ', 2.5],
      ['3', 3],
      ['3.0', 3],
      ['.5', 0.5],
      ['10', 10],
    ])('長さ %s は %d 秒として送る', (seconds, expected) => {
      expect(checkSoundForm(formWith({ seconds })).request?.seconds).toBe(expected);
    });

    it('シードを入れたら数にする（上限 4294967295 まで）', () => {
      expect(checkSoundForm(formWith({ seed: '4294967295' })).request?.seed).toBe(4294967295);
      expect(checkSoundForm(formWith({ seed: ' 0 ' })).request?.seed).toBe(0);
    });

    it.each([
      [{ prompt: '' }, 'prompt', '作りたい音を入力してください'],
      [{ prompt: '   ' }, 'prompt', '作りたい音を入力してください'],
      [{ prompt: 'a'.repeat(501) }, 'prompt', '作りたい音は 500 文字以内で入力してください'],
      [
        { negativePrompt: 'a'.repeat(501) },
        'negativePrompt',
        '除きたい音は 500 文字以内で入力してください',
      ],
      ...['0', '0.05', '10.1', '2.55', '-1', '', 'abc', '1e1'].map(
        (seconds) =>
          [
            { seconds },
            'seconds',
            '長さは 0.1〜10.0 の数で入力してください（0.1 秒刻み）',
          ] as const,
      ),
      [{ steps: '9' }, 'steps', 'ステップは 10〜50 の整数で入力してください'],
      [{ steps: '51' }, 'steps', 'ステップは 10〜50 の整数で入力してください'],
      [{ steps: '25.5' }, 'steps', 'ステップは 10〜50 の整数で入力してください'],
      [{ steps: '' }, 'steps', 'ステップは 10〜50 の整数で入力してください'],
      [
        { seed: '4294967296' },
        'seed',
        'シードは 0〜4294967295 の整数で入力してください（空なら毎回変わります）',
      ],
      [
        { seed: '-1' },
        'seed',
        'シードは 0〜4294967295 の整数で入力してください（空なら毎回変わります）',
      ],
    ] as const)('%o は %s の理由を出し、本文を作らない', (overrides, field, message) => {
      const check = checkSoundForm(formWith(overrides));
      expect(check.errors[field]).toBe(message);
      expect(check.request).toBeNull();
    });

    it('500 文字ちょうどは通る（絵文字も1文字として数える）', () => {
      expect(checkSoundForm(formWith({ prompt: '🔔'.repeat(500) })).request).not.toBeNull();
    });

    it('日本語の文字があっても止めない（注意だけ）', () => {
      expect(checkSoundForm(formWith({ prompt: '木のドアを3回ノック' })).request).not.toBeNull();
    });
  });

  it.each([
    ['ひらがな', 'のっく', true],
    ['カタカナ', 'ノック', true],
    ['半角カタカナ', 'ﾉｯｸ', true],
    ['漢字', '扉', true],
    ['英語', 'three knocks on a wooden door', false],
    ['記号・全角の数字', '「１２３」！', false],
    ['空', '', false],
  ])('日本語の文字の判定：%s', (_, value, expected) => {
    expect(containsJapanese(value)).toBe(expected);
  });

  it('同じ設定で入力：説明・除きたい音・長さ・ステップ・シードを写す', () => {
    expect(
      copyGenerationToForm(
        soundGeneration({
          prompt: 'rain',
          negative_prompt: 'music',
          seconds: 7,
          steps: 40,
          seed: 9,
        }),
      ),
    ).toEqual({ prompt: 'rain', negativePrompt: 'music', seconds: '7.0', steps: '40', seed: '9' });
    expect(copyGenerationToForm(soundGeneration({ seconds: 0.3 })).seconds).toBe('0.3');
  });
});
