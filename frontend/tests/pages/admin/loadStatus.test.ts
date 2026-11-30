import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  toComfyUILoadStatus,
  toLoadStatus,
  toOllamaLoadStatus,
} from '../../../src/pages/admin/loadStatus';

const BASE = { isPending: false, isError: false, isFetching: false, error: null };

describe('toLoadStatus', () => {
  it('取得中は loading、読み込めたら null', () => {
    expect(toLoadStatus({ ...BASE, isPending: true }, '一覧')).toEqual({ kind: 'loading' });
    expect(toLoadStatus(BASE, '一覧')).toBeNull();
  });

  it('404 は notFound、そのほかはエラーの文言', () => {
    expect(toLoadStatus({ ...BASE, isError: true, error: new ApiError(404, 'x') }, '一覧')).toEqual(
      { kind: 'notFound' },
    );
    expect(toLoadStatus({ ...BASE, isError: true, error: new ApiError(500, 'x') }, '一覧')).toEqual(
      { kind: 'error', message: '一覧を読み込めませんでした（500）' },
    );
  });

  it('失敗したあとに取り直している間は loading', () => {
    expect(
      toLoadStatus(
        { ...BASE, isError: true, isFetching: true, error: new ApiError(500, 'x') },
        '一覧',
      ),
    ).toEqual({ kind: 'loading' });
  });
});

describe('toOllamaLoadStatus', () => {
  it('503 は「Ollama に接続できません（503）」、そのほかは toLoadStatus と同じ', () => {
    expect(
      toOllamaLoadStatus({ ...BASE, isError: true, error: new ApiError(503, 'x') }, 'LLM の一覧'),
    ).toEqual({ kind: 'error', message: 'Ollama に接続できません（503）' });
    expect(
      toOllamaLoadStatus({ ...BASE, isError: true, error: new ApiError(500, 'x') }, 'LLM の一覧'),
    ).toEqual({ kind: 'error', message: 'LLM の一覧を読み込めませんでした（500）' });
    expect(toOllamaLoadStatus({ ...BASE, isPending: true }, 'LLM の一覧')).toEqual({
      kind: 'loading',
    });
    expect(toOllamaLoadStatus(BASE, 'LLM の一覧')).toBeNull();
  });
});

describe('toComfyUILoadStatus', () => {
  it('503 は「ComfyUI に接続できません（503）」、そのほかは toLoadStatus と同じ', () => {
    const target = '画像生成モデルの一覧';
    expect(
      toComfyUILoadStatus({ ...BASE, isError: true, error: new ApiError(503, 'x') }, target),
    ).toEqual({ kind: 'error', message: 'ComfyUI に接続できません（503）' });
    expect(
      toComfyUILoadStatus({ ...BASE, isError: true, error: new ApiError(500, 'x') }, target),
    ).toEqual({ kind: 'error', message: '画像生成モデルの一覧を読み込めませんでした（500）' });
    expect(toComfyUILoadStatus({ ...BASE, isPending: true }, target)).toEqual({
      kind: 'loading',
    });
    expect(toComfyUILoadStatus(BASE, target)).toBeNull();
  });
});
