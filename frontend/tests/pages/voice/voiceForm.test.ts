import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  INITIAL_FORM,
  NO_VOICES_MESSAGE,
  changeVoice,
  checkVoiceForm,
  copyGenerationToForm,
  defaultStyle,
  formatTextLength,
  selectOptions,
  stylesOf,
  toVoiceSelectState,
  withDefaultVoice,
  type VoiceForm,
} from '../../../src/pages/voice/voiceForm';
import { VOICES, voiceGeneration } from '../../helpers/voiceFixtures';

/** 確認に通る入力 */
const VALID: VoiceForm = {
  text: 'こんにちは。',
  voice: 'jvnv-F1-jp',
  style: 'Neutral',
  speed: '1.0',
  styleWeight: '1.0',
  pitch: '1.0',
};

describe('voiceForm', () => {
  it('最初の値：文章は空、声・スタイルは声の一覧を読むまで空、数は 1.0', () => {
    expect(INITIAL_FORM).toEqual({
      text: '',
      voice: '',
      style: '',
      speed: '1.0',
      styleWeight: '1.0',
      pitch: '1.0',
    });
  });

  it('文字数の表示（絵文字も 1 文字）', () => {
    expect(formatTextLength('')).toBe('0 / 300');
    expect(formatTextLength('こんにちは😀')).toBe('6 / 300');
  });

  describe('確認', () => {
    it('通れば本文を作る（改行もそのまま送る）', () => {
      const check = checkVoiceForm({
        ...VALID,
        text: '一行目\n二行目',
        speed: '1.5',
        styleWeight: '3',
        pitch: '0.9',
      });
      expect(check.errors).toEqual({
        text: null,
        voice: null,
        style: null,
        speed: null,
        styleWeight: null,
        pitch: null,
      });
      expect(check.request).toEqual({
        text: '一行目\n二行目',
        voice: 'jvnv-F1-jp',
        style: 'Neutral',
        speed: 1.5,
        style_weight: 3,
        pitch: 0.9,
      });
    });

    it.each([
      ['', '文章を入力してください'],
      [' \n ', '文章を入力してください'],
      ['あ'.repeat(301), '文章は 300 文字以内で入力してください'],
    ])('文章 %j は通らない', (text, message) => {
      const check = checkVoiceForm({ ...VALID, text });
      expect(check.errors.text).toBe(message);
      expect(check.request).toBeNull();
    });

    it('300 文字ちょうどは通る', () => {
      expect(checkVoiceForm({ ...VALID, text: 'あ'.repeat(300) }).request).not.toBeNull();
    });

    it('声・スタイルを選んでいないときは通らない', () => {
      const check = checkVoiceForm({ ...VALID, voice: '', style: '' });
      expect(check.errors.voice).toBe('声を選んでください');
      expect(check.errors.style).toBe('スタイルを選んでください');
      expect(check.request).toBeNull();
    });

    it.each([
      ['speed', '0.5', true],
      ['speed', '2.0', true],
      ['speed', '0.4', false],
      ['speed', '2.1', false],
      ['speed', '1.05', false],
      ['speed', '', false],
      ['speed', 'abc', false],
      ['styleWeight', '0', true],
      ['styleWeight', '10', true],
      ['styleWeight', '10.1', false],
      ['styleWeight', '-1', false],
      ['pitch', '0.7', true],
      ['pitch', '1.3', true],
      ['pitch', '0.6', false],
      ['pitch', '1.4', false],
    ] as const)('%s が %j なら通る：%s', (field, value, ok) => {
      const check = checkVoiceForm({ ...VALID, [field]: value });
      expect(check.errors[field] === null).toBe(ok);
      expect(check.request !== null).toBe(ok);
    });

    it('範囲の外の理由（小数第 1 位まで）', () => {
      const check = checkVoiceForm({ ...VALID, speed: '3', styleWeight: '11', pitch: '2' });
      expect(check.errors.speed).toBe('速さは 0.5〜2.0 の数で入力してください（小数第 1 位まで）');
      expect(check.errors.styleWeight).toBe(
        'スタイルの強さは 0.0〜10.0 の数で入力してください（小数第 1 位まで）',
      );
      expect(check.errors.pitch).toBe(
        '声の高さは 0.7〜1.3 の数で入力してください（小数第 1 位まで）',
      );
    });
  });

  describe('声とスタイル', () => {
    it('最初のスタイルは Neutral。なければ最初のスタイル、なければ空', () => {
      expect(defaultStyle(['Angry', 'Neutral'])).toBe('Neutral');
      expect(defaultStyle(['Angry', 'Happy'])).toBe('Angry');
      expect(defaultStyle([])).toBe('');
    });

    it('声を変えたとき、今のスタイルが新しい声にもあれば残す', () => {
      const form = { ...VALID, style: 'Happy' };
      expect(changeVoice(form, 'jvnv-M1-jp', VOICES)).toMatchObject({
        voice: 'jvnv-M1-jp',
        style: 'Happy',
      });
    });

    it('声を変えたとき、今のスタイルが新しい声になければ Neutral（なければ最初）にする', () => {
      expect(changeVoice({ ...VALID, style: 'Sad' }, 'jvnv-M1-jp', VOICES).style).toBe('Neutral');
      const voices = [...VOICES, { name: 'other', styles: ['Calm', 'Loud'] }];
      expect(changeVoice({ ...VALID, style: 'Sad' }, 'other', voices).style).toBe('Calm');
    });

    it('声の一覧を読んだら、まだ選んでいなければ最初の声とそのスタイルを選ぶ', () => {
      expect(withDefaultVoice(INITIAL_FORM, VOICES)).toMatchObject({
        voice: 'jvnv-F1-jp',
        style: 'Neutral',
      });
      // 選んでいれば（一覧にない声でも）そのまま
      const reused = { ...VALID, voice: 'old-voice', style: 'Old' };
      expect(withDefaultVoice(reused, VOICES)).toBe(reused);
      // 声が 1 つもなければそのまま
      expect(withDefaultVoice(INITIAL_FORM, [])).toBe(INITIAL_FORM);
    });

    it('選択肢：今の値が一覧になければ先頭に足す', () => {
      expect(selectOptions(['a', 'b'], 'b')).toEqual(['a', 'b']);
      expect(selectOptions(['a', 'b'], 'x')).toEqual(['x', 'a', 'b']);
      expect(selectOptions(['a', 'b'], '')).toEqual(['a', 'b']);
    });

    it('選んでいる声のスタイル（一覧になければ空）', () => {
      expect(stylesOf(VOICES, 'jvnv-M1-jp')).toEqual(['Happy', 'Neutral', 'Surprise']);
      expect(stylesOf(VOICES, 'x')).toEqual([]);
    });
  });

  describe('声・スタイルの選択欄の状態', () => {
    /** 読み込めた（エラーもない）ときの状態 */
    const LOADED = { isPending: false, isError: false, isFetching: false, error: null };

    it('読み込み中は loading（失敗したあとの再読み込みの間も）', () => {
      expect(toVoiceSelectState({ ...LOADED, isPending: true }, [], VALID)).toEqual({
        kind: 'loading',
      });
      const error = new ApiError(503, 'x', {});
      expect(
        toVoiceSelectState({ ...LOADED, isError: true, isFetching: true, error }, [], VALID),
      ).toEqual({ kind: 'loading' });
    });

    it('読み込みに失敗したら error（状態の番号、または接続できない）', () => {
      const error = new ApiError(503, 'x', {});
      expect(toVoiceSelectState({ ...LOADED, isError: true, error }, [], VALID)).toEqual({
        kind: 'error',
        message: '声の一覧を読み込めませんでした（503）',
      });
      expect(
        toVoiceSelectState({ ...LOADED, isError: true, error: new TypeError('x') }, [], VALID),
      ).toEqual({
        kind: 'error',
        message: '声の一覧を読み込めませんでした（サーバーに接続できませんでした）',
      });
    });

    it('声が 1 つもなければ empty', () => {
      expect(toVoiceSelectState(LOADED, [], VALID)).toEqual({
        kind: 'empty',
        message: NO_VOICES_MESSAGE,
      });
    });

    it('声があれば ready で、声の選択肢と、選んでいる声のスタイルの選択肢を返す', () => {
      expect(toVoiceSelectState(LOADED, VOICES, { voice: 'jvnv-M1-jp', style: 'Happy' })).toEqual({
        kind: 'ready',
        voiceOptions: ['jvnv-F1-jp', 'jvnv-M1-jp'],
        styleOptions: ['Happy', 'Neutral', 'Surprise'],
      });
    });

    it('今の声・スタイルが一覧になければ、選択肢の先頭に足す', () => {
      expect(toVoiceSelectState(LOADED, VOICES, { voice: 'old-voice', style: 'Calm' })).toEqual({
        kind: 'ready',
        voiceOptions: ['old-voice', 'jvnv-F1-jp', 'jvnv-M1-jp'],
        styleOptions: ['Calm'],
      });
    });
  });

  it('同じ設定で入力：文章・声・スタイル・数（小数第 1 位まで）を写す', () => {
    expect(
      copyGenerationToForm(
        voiceGeneration({
          text: 'a\nb',
          voice: 'gone-voice',
          style: 'Sad',
          speed: 1.5,
          style_weight: 3,
          pitch: 0.9,
        }),
      ),
    ).toEqual({
      text: 'a\nb',
      voice: 'gone-voice',
      style: 'Sad',
      speed: '1.5',
      styleWeight: '3.0',
      pitch: '0.9',
    });
  });
});
