import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  EMBEDDER_UNAVAILABLE_MESSAGE,
  MODE_OPTIONS,
  formatThreshold,
  imageDataUrl,
  imageProblemMessage,
  toResultItem,
  toResultSummary,
  toSearchErrorAction,
} from '../../../src/pages/image-search/imageSearchModel';
import {
  characterResponse,
  searchResult,
  similarResponse,
} from '../../helpers/imageSearchFixtures';

function apiError(status: number, detail?: string) {
  return new ApiError(status, `API エラー（${status}）`, detail ? { detail } : undefined);
}

describe('imageSearchModel', () => {
  it('検索の種類は「同じキャラ」「類似画像」の順で、説明を持つ', () => {
    expect(MODE_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ['character', '同じキャラ'],
      ['similar', '類似画像'],
    ]);
    expect(MODE_OPTIONS[0].description).toBe(
      '同じキャラクターが写っている画像を、近い順に探します',
    );
  });

  it('送る前の確認の文言', () => {
    expect(imageProblemMessage('extension')).toBe('JPEG・PNG・WebP の画像を選んでください');
    expect(imageProblemMessage('size')).toBe('10MB までの画像を選んでください');
  });

  it('プレビューの data URL は、ファイルの形式を使い、なければ拡張子から決める', () => {
    expect(imageDataUrl({ name: 'a.png', type: 'image/png' }, 'AQID')).toBe(
      'data:image/png;base64,AQID',
    );
    expect(imageDataUrl({ name: 'A.JPG', type: '' }, 'AQID')).toBe('data:image/jpeg;base64,AQID');
    expect(imageDataUrl({ name: 'a.webp', type: '' }, 'AQID')).toBe('data:image/webp;base64,AQID');
  });

  describe('toSearchErrorAction', () => {
    it('400 は API のメッセージを出し、プロジェクトの情報を取り直す', () => {
      expect(toSearchErrorAction(apiError(400, 'この画像ライブラリは使えません'))).toEqual({
        message: 'この画像ライブラリは使えません',
        refetchProject: true,
      });
      expect(toSearchErrorAction(apiError(400, '画像として読み込めませんでした'))).toEqual({
        message: '画像として読み込めませんでした',
        refetchProject: true,
      });
    });

    it('403 は「この機能はこのプロジェクトでは使えません」を出し、プロジェクトの情報を取り直す', () => {
      expect(toSearchErrorAction(apiError(403))).toEqual({
        message: 'この機能はこのプロジェクトでは使えません',
        refetchProject: true,
      });
    });

    it('503 は「画像の特徴を作るサービスに接続できません」', () => {
      expect(
        toSearchErrorAction(apiError(503, '画像の特徴を作るサービスに接続できません')).message,
      ).toBe('画像の特徴を作るサービスに接続できません');
      // detail がないときも同じ文言
      expect(toSearchErrorAction(apiError(503)).message).toBe(EMBEDDER_UNAVAILABLE_MESSAGE);
    });

    it('401 は何も出さない（ログイン画面へ移る）', () => {
      expect(toSearchErrorAction(apiError(401))).toEqual({ message: null, refetchProject: false });
    });

    it('そのほかは「検索できませんでした（500）」の形。接続できないときはその旨', () => {
      expect(toSearchErrorAction(apiError(500))).toEqual({
        message: '検索できませんでした（500）',
        refetchProject: false,
      });
      expect(toSearchErrorAction(apiError(422)).message).toBe('検索できませんでした（422）');
      expect(toSearchErrorAction(new TypeError('Failed to fetch')).message).toBe(
        '検索できませんでした（サーバーに接続できませんでした）',
      );
    });
  });

  it('しきい値は小数第 3 位まで出し、3 桁目が 0 なら 2 桁にする', () => {
    expect(formatThreshold(0.8)).toBe('0.80');
    expect(formatThreshold(0.85)).toBe('0.85');
    expect(formatThreshold(0.805)).toBe('0.805');
    expect(formatThreshold(1)).toBe('1.00');
  });

  describe('toResultSummary', () => {
    it('同じキャラは比べた数だけ', () => {
      expect(toResultSummary(characterResponse(undefined, 1234))).toEqual({
        searched: '1,234 枚から探しました',
        nearDuplicates: null,
      });
    });

    it('類似画像は、しきい値と「ほぼ同じ」の数も出す', () => {
      expect(toResultSummary(similarResponse())).toEqual({
        searched: '24 枚から探しました',
        nearDuplicates: 'ほぼ同じ（スコア 0.80 以上）：1 枚',
      });
    });
  });

  it('結果の 1枚分は、順位・スコア（小数第 3 位まで）・印・サムネイルのアドレスを持つ', () => {
    expect(toResultItem(3, searchResult({ score: 0.9, is_near_duplicate: true }), 0)).toEqual({
      id: 7,
      rank: 1,
      name: 'chara_01.png',
      score: '0.900',
      isNearDuplicate: true,
      thumbnailUrl: '/api/projects/3/library-images/7/thumbnail',
    });
    expect(toResultItem(3, searchResult({ score: -0.1234 }), 4)).toMatchObject({
      rank: 5,
      score: '-0.123',
    });
  });
});
