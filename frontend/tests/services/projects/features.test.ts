import { describe, expect, it } from 'vitest';
import {
  enabledFeatures,
  featureFromPath,
  featureInfo,
  featureLabels,
  firstEnabledFeature,
  hasImageLibraries,
  imageLibrariesPath,
  projectPath,
  projectSwitchPath,
} from '../../../src/services/projects/features';

const ALL = {
  chat: true,
  image: true,
  rag: true,
  image_search: true,
  model3d: true,
  sound: true,
  voice: true,
};
const NONE = {
  chat: false,
  image: false,
  rag: false,
  image_search: false,
  model3d: false,
  sound: false,
  voice: false,
};

describe('features', () => {
  it('有効な機能だけを、チャット → 画像生成 → RAG → 画像検索 → 3D モデル → 効果音 → ボイスの順に返す', () => {
    expect(enabledFeatures(ALL).map((f) => f.key)).toEqual([
      'chat',
      'image',
      'rag',
      'image_search',
      'model3d',
      'sound',
      'voice',
    ]);
    expect(
      enabledFeatures({
        chat: false,
        image: true,
        rag: true,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      }).map((f) => f.key),
    ).toEqual(['image', 'rag']);
    expect(enabledFeatures(NONE)).toEqual([]);
  });

  it.each([
    [ALL, 'chat'],
    [
      {
        chat: false,
        image: false,
        rag: true,
        image_search: true,
        model3d: false,
        sound: false,
        voice: false,
      },
      'rag',
    ],
    [
      {
        chat: false,
        image: true,
        rag: true,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
      'image',
    ],
    [
      {
        chat: false,
        image: false,
        rag: false,
        image_search: true,
        model3d: false,
        sound: false,
        voice: false,
      },
      'image_search',
    ],
  ] as const)('最初の機能を返す（%o → %s）', (features, expected) => {
    expect(firstEnabledFeature(features)?.key).toBe(expected);
  });

  it('有効な機能がなければ、最初の機能は null', () => {
    expect(firstEnabledFeature(NONE)).toBeNull();
  });

  it.each([
    ['chat', 'chat'],
    ['images', 'image'],
    ['rag', 'rag'],
    ['image-search', 'image_search'],
    ['model3d', 'model3d'],
    ['sound', 'sound'],
    ['voice', 'voice'],
    ['image', null],
    ['image_search', null],
    ['', null],
    [undefined, null],
  ])('画面のアドレスの %s は機能 %s', (path, expected) => {
    expect(featureFromPath(path)).toBe(expected);
  });

  it('プロジェクトの画面のアドレスを作る', () => {
    expect(projectPath(3)).toBe('/projects/3');
    expect(projectPath(3, 'chat')).toBe('/projects/3/chat');
    expect(projectPath(3, 'image')).toBe('/projects/3/images');
    expect(projectPath(3, 'rag')).toBe('/projects/3/rag');
    expect(projectPath(3, 'image_search')).toBe('/projects/3/image-search');
    expect(projectPath(3, 'model3d')).toBe('/projects/3/model3d');
    expect(projectPath(3, 'sound')).toBe('/projects/3/sound');
    expect(projectPath(3, 'voice')).toBe('/projects/3/voice');
  });

  it('機能の名前', () => {
    expect(featureInfo('image').label).toBe('画像生成');
    expect(featureInfo('image_search').label).toBe('画像検索');
    expect(featureInfo('model3d').label).toBe('3D モデル');
    expect(featureInfo('sound').label).toBe('効果音');
    expect(featureInfo('voice').label).toBe('ボイス');
  });

  it('有効な機能の名前を「・」で並べる。なければ「なし」', () => {
    expect(
      featureLabels({
        chat: true,
        image: true,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      }),
    ).toBe('チャット・画像生成');
    expect(featureLabels(ALL)).toBe('チャット・画像生成・RAG・画像検索・3D モデル・効果音・ボイス');
    expect(featureLabels(NONE)).toBe('なし');
  });

  it('画像ライブラリは、画像検索が有効なときだけ。アドレスは /projects/{id}/image-libraries', () => {
    expect(hasImageLibraries(ALL)).toBe(true);
    expect(hasImageLibraries({ ...ALL, image_search: false })).toBe(false);
    expect(imageLibrariesPath(3)).toBe('/projects/3/image-libraries');
    // 画像ライブラリは機能ではない（最初の機能・機能の名前には入れない）
    expect(featureFromPath('image-libraries')).toBeNull();
    expect(featureLabels(ALL)).not.toContain('画像ライブラリ');
  });

  it.each([
    // 同じ機能の画面へ移る。移った先で無効なら /projects/{id}
    ['chat', ALL, '/projects/5/chat'],
    ['chat', { ...ALL, chat: false }, '/projects/5'],
    ['image-search', ALL, '/projects/5/image-search'],
    // 3D モデルの詳細（model3d/12）からは、移った先で 3D モデルが有効なら /model3d（詳細は開かない。18_screen_model3d.md の「2.」）
    ['model3d', ALL, '/projects/5/model3d'],
    ['model3d', { ...ALL, model3d: false }, '/projects/5'],
    // 効果音は画像生成と同じ扱い（19_screen_sound.md の「2.」）
    ['sound', ALL, '/projects/5/sound'],
    ['sound', { ...ALL, sound: false }, '/projects/5'],
    // ボイスも同じ扱い（1A_screen_voice.md の「2.」）
    ['voice', ALL, '/projects/5/voice'],
    ['voice', { ...ALL, voice: false }, '/projects/5'],
    // 画像ライブラリの画面からは、移った先で画像検索が有効なら画像ライブラリの画面へ、無効なら /projects/{id}
    ['image-libraries', ALL, '/projects/5/image-libraries'],
    ['image-libraries', { ...ALL, image_search: false }, '/projects/5'],
    // 機能の画面でないとき
    ['foo', ALL, '/projects/5'],
    [undefined, ALL, '/projects/5'],
  ] as const)(
    'プロジェクトを切り替えたときの移る先（今の画面 %s）',
    (current, features, expected) => {
      expect(projectSwitchPath(5, features, current)).toBe(expected);
    },
  );
});
