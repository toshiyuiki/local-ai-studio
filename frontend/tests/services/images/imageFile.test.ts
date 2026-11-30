import { describe, expect, it } from 'vitest';
import {
  checkImageFile,
  FileReadError,
  hasImageExtension,
  IMAGE_FILE_ACCEPT,
  IMAGE_MAX_BYTES,
  imageMimeTypeFromName,
  readFileAsBase64,
} from '../../../src/services/images/imageFile';

describe('images/imageFile', () => {
  it('拡張子は .jpg・.jpeg・.png・.webp（大文字・小文字は区別しない）', () => {
    expect(hasImageExtension('a.jpg')).toBe(true);
    expect(hasImageExtension('a.JPEG')).toBe(true);
    expect(hasImageExtension('a.Png')).toBe(true);
    expect(hasImageExtension('a.webp')).toBe(true);
    expect(hasImageExtension('a.gif')).toBe(false);
    expect(hasImageExtension('a.avif')).toBe(false);
    expect(hasImageExtension('png')).toBe(false);
    expect(IMAGE_FILE_ACCEPT).toBe('.jpg,.jpeg,.png,.webp');
  });

  it('拡張子から形式（MIME タイプ）を決める。ほかの拡張子は null', () => {
    expect(imageMimeTypeFromName('a.jpg')).toBe('image/jpeg');
    expect(imageMimeTypeFromName('a.JPEG')).toBe('image/jpeg');
    expect(imageMimeTypeFromName('a.Png')).toBe('image/png');
    expect(imageMimeTypeFromName('a.webp')).toBe('image/webp');
    expect(imageMimeTypeFromName('a.gif')).toBeNull();
  });

  it('拡張子 → 大きさ（10MB まで）の順に確かめる', () => {
    expect(checkImageFile({ name: 'a.png', size: IMAGE_MAX_BYTES })).toBeNull();
    expect(checkImageFile({ name: 'a.png', size: IMAGE_MAX_BYTES + 1 })).toBe('size');
    expect(checkImageFile({ name: 'a.gif', size: IMAGE_MAX_BYTES + 1 })).toBe('extension');
    expect(IMAGE_MAX_BYTES).toBe(10_485_760);
  });

  it('ファイルを base64 にする（先頭の data:...;base64, を取り除く）', async () => {
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', {
      type: 'image/png',
    });
    await expect(readFileAsBase64(file)).resolves.toBe('iVBORw==');
  });

  it('種類のないファイルも base64 にする', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.webp');
    await expect(readFileAsBase64(file)).resolves.toBe('AQID');
  });

  it('FileReadError のメッセージ', () => {
    expect(new FileReadError().message).toBe('ファイルを読み込めませんでした');
  });
});
