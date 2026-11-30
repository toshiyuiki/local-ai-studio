import { describe, expect, it } from 'vitest';
import {
  activeLabel,
  archivedLabel,
  documentStatusLabel,
  formatModelSize,
  roleLabel,
} from '../../../src/services/admin/format';

describe('admin/format', () => {
  it('ロール・状態の表示', () => {
    expect(roleLabel('admin')).toBe('管理者');
    expect(roleLabel('user')).toBe('一般');
    expect(activeLabel(true)).toBe('有効');
    expect(activeLabel(false)).toBe('無効');
    expect(archivedLabel(false)).toBe('利用中');
    expect(archivedLabel(true)).toBe('アーカイブ済み');
  });

  it('モデルのサイズは MB（小数1桁）、1024 MB 以上は GB で表示する', () => {
    expect(formatModelSize(397821319)).toBe('379.4 MB');
    expect(formatModelSize(1024 * 1024 * 1023.94)).toBe('1023.9 MB');
    expect(formatModelSize(1024 * 1024 * 1024)).toBe('1.0 GB');
    expect(formatModelSize(1024 * 1024 * 1023.96)).toBe('1.0 GB');
    expect(formatModelSize(2254857830)).toBe('2.1 GB');
  });

  it('文書の状態を表示の文言にする', () => {
    expect(documentStatusLabel('pending')).toBe('待機中');
    expect(documentStatusLabel('processing')).toBe('処理中');
    expect(documentStatusLabel('ready')).toBe('完了');
    expect(documentStatusLabel('error')).toBe('エラー');
  });
});
