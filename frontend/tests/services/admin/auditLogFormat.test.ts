import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTION_CATEGORIES,
  auditActionLabel,
  auditTargetLabel,
  auditUserLabel,
  formatAuditDetail,
} from '../../../src/services/admin/auditLogFormat';

describe('admin/auditLogFormat', () => {
  it('action を日本語にする（24_api_usage_audit.md の「4.」の「操作」の文言）', () => {
    expect(auditActionLabel('admin.project.update')).toBe('プロジェクトの変更');
    expect(auditActionLabel('auth.login_failed')).toBe('ログインの失敗');
    expect(auditActionLabel('admin.member.remove')).toBe('メンバーから外す');
    expect(auditActionLabel('rag.message.send')).toBe('RAG の送信');
    expect(auditActionLabel('image.generation.cancel')).toBe('生成の取り消し');
  });

  it('フェーズ7の操作を日本語にする（25_api_image_search.md の「7.」の「操作」の文言）', () => {
    expect(auditActionLabel('admin.project_image_libraries.update')).toBe(
      '利用できる画像ライブラリの設定',
    );
    expect(auditActionLabel('admin.image_library.create')).toBe('画像ライブラリの作成');
    expect(auditActionLabel('admin.image_library.update')).toBe('画像ライブラリの変更');
    expect(auditActionLabel('admin.library_image.create')).toBe('画像の登録');
    expect(auditActionLabel('admin.library_image.delete')).toBe('画像の削除');
    expect(auditActionLabel('admin.library_image.retry')).toBe('特徴のやり直し');
    expect(auditActionLabel('image_search.search')).toBe('画像検索');
  });

  it('フェーズ7の対象（画像ライブラリ・ライブラリの画像）を「画像ライブラリ #1」の形にする', () => {
    expect(auditTargetLabel({ target_type: 'image_library', target_id: 1 })).toBe(
      '画像ライブラリ #1',
    );
    expect(auditTargetLabel({ target_type: 'library_image', target_id: 7 })).toBe(
      'ライブラリの画像 #7',
    );
  });

  it('フェーズ9の操作（3D モデル）の日本語と、対象を「3D モデル #12」の形にする', () => {
    expect(auditActionLabel('model3d.item.create')).toBe('3D モデルの作成');
    expect(auditActionLabel('model3d.item.update')).toBe('3D モデルの名前の変更');
    expect(auditActionLabel('model3d.item.delete')).toBe('3D モデルの削除');
    expect(auditTargetLabel({ target_type: 'model3d_item', target_id: 12 })).toBe('3D モデル #12');
  });

  it('フェーズ10の操作（効果音）の日本語と、対象を「効果音 #7」の形にする', () => {
    expect(auditActionLabel('sound.generation.create')).toBe('効果音の生成の作成');
    expect(auditActionLabel('sound.generation.cancel')).toBe('効果音の生成の取り消し');
    expect(auditActionLabel('sound.generation.delete')).toBe('効果音の生成の削除');
    expect(auditTargetLabel({ target_type: 'sound_generation', target_id: 7 })).toBe('効果音 #7');
  });

  it('フェーズ11の操作（ボイス）の日本語と、対象を「ボイス #3」の形にする', () => {
    expect(auditActionLabel('voice.generation.create')).toBe('ボイスの生成の作成');
    expect(auditActionLabel('voice.generation.cancel')).toBe('ボイスの生成の取り消し');
    expect(auditActionLabel('voice.generation.delete')).toBe('ボイスの生成の削除');
    expect(auditTargetLabel({ target_type: 'voice_generation', target_id: 3 })).toBe('ボイス #3');
  });

  it('一覧にない action は、そのまま出す', () => {
    expect(auditActionLabel('admin.something.new')).toBe('admin.something.new');
  });

  it('操作の種類の選択肢は、すべて・ログイン・管理・チャット・RAG・画像生成・画像検索・3D モデル・効果音・ボイス（前方一致の値）', () => {
    expect(AUDIT_ACTION_CATEGORIES).toEqual([
      { value: '', label: 'すべて' },
      { value: 'auth.', label: 'ログイン' },
      { value: 'admin.', label: '管理' },
      { value: 'chat.', label: 'チャット' },
      { value: 'rag.', label: 'RAG' },
      { value: 'image.', label: '画像生成' },
      { value: 'image_search.', label: '画像検索' },
      { value: 'model3d.', label: '3D モデル' },
      { value: 'sound.', label: '効果音' },
      { value: 'voice.', label: 'ボイス' },
    ]);
  });

  it('対象を「会話 #12」の形にする。ないときは空', () => {
    expect(auditTargetLabel({ target_type: 'conversation', target_id: 12 })).toBe('会話 #12');
    expect(auditTargetLabel({ target_type: 'user', target_id: 3 })).toBe('ユーザー #3');
    expect(auditTargetLabel({ target_type: 'image_generation', target_id: 5 })).toBe('画像生成 #5');
    expect(auditTargetLabel({ target_type: null, target_id: null })).toBe('');
  });

  it('ユーザーは「表示名（ログイン ID）」。ユーザーがいないときはログイン ID だけ', () => {
    expect(auditUserLabel({ login_id: 'taro', display_name: '山田太郎' })).toBe('山田太郎（taro）');
    expect(auditUserLabel({ login_id: 'unknown', display_name: null })).toBe('unknown');
  });

  it('detail を「項目: 値」の形で並べる。空のときは空', () => {
    expect(formatAuditDetail({})).toBe('');
    expect(formatAuditDetail({ reason: 'invalid_credentials' })).toBe(
      'reason: invalid_credentials',
    );
    expect(
      formatAuditDetail({ display_name: '山田', is_active: false, password_reset: true }),
    ).toBe('display_name: 山田、is_active: false、password_reset: true');
    expect(formatAuditDetail({ added: ['qwen3:4b', 'gemma3'], removed: [] })).toBe(
      'added: [qwen3:4b, gemma3]、removed: []',
    );
    expect(formatAuditDetail({ features: { image: true, chat: false }, batch_size: 2 })).toBe(
      'features: {image: true, chat: false}、batch_size: 2',
    );
    expect(formatAuditDetail({ description: null })).toBe('description: null');
  });
});
