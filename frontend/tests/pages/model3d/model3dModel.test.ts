import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  checkScriptForm,
  componentsWarning,
  displayTitle,
  downloadFileName,
  formatModel3dStats,
  formatScriptLength,
  formatSize,
  shouldConfirmReplace,
  toCreateErrorAction,
  toGuideCopyErrorMessage,
  toOperationErrorMessage,
  validateModel3dTitle,
} from '../../../src/pages/model3d/model3dModel';
import { ClipboardError } from '../../../src/services/clipboard/clipboard';
import { MUG_SCRIPT, model3dItem } from '../../helpers/model3dFixtures';

describe('model3dModel', () => {
  describe('台本の区画の確認', () => {
    it('名前の前後の空白を除いて送る。台本はそのまま送る', () => {
      expect(checkScriptForm({ title: '  マグカップ  ', script: `  ${MUG_SCRIPT}\n` })).toEqual({
        errors: { title: null, script: null },
        request: { title: 'マグカップ', script: `  ${MUG_SCRIPT}\n` },
      });
    });

    it('名前は空でもよい', () => {
      expect(checkScriptForm({ title: '', script: 'a' }).request).toEqual({
        title: '',
        script: 'a',
      });
    });

    it('台本が空・空白だけなら送らない', () => {
      expect(checkScriptForm({ title: '', script: '' })).toEqual({
        errors: { title: null, script: '台本を入力してください' },
        request: null,
      });
      expect(checkScriptForm({ title: '', script: ' \n\t ' }).errors.script).toBe(
        '台本を入力してください',
      );
    });

    it('台本は 20,000 文字まで（絵文字も 1 文字）', () => {
      expect(checkScriptForm({ title: '', script: 'a'.repeat(20000) }).errors.script).toBeNull();
      expect(checkScriptForm({ title: '', script: '😀'.repeat(20000) }).errors.script).toBeNull();
      expect(checkScriptForm({ title: '', script: 'a'.repeat(20001) }).errors.script).toBe(
        '台本は 20,000 文字以内で入力してください',
      );
    });

    it('名前は前後の空白を除いて 100 文字まで', () => {
      expect(validateModel3dTitle(` ${'a'.repeat(100)} `)).toBeNull();
      expect(validateModel3dTitle('a'.repeat(101))).toBe('名前は 100 文字以内で入力してください');
      expect(checkScriptForm({ title: 'a'.repeat(101), script: 'a' }).request).toBeNull();
    });

    it('台本の文字数を「1,234 / 20,000 文字」の形にする', () => {
      expect(formatScriptLength('')).toBe('0 / 20,000 文字');
      expect(formatScriptLength('a'.repeat(1234))).toBe('1,234 / 20,000 文字');
    });
  });

  describe('詳細の表示', () => {
    it('名前が空なら「（名前なし）」', () => {
      expect(displayTitle('')).toBe('（名前なし）');
      expect(displayTitle('机')).toBe('机');
    });

    it('寸法は cm で小数第 1 位まで。1m 以上の辺があれば m で小数第 2 位まで', () => {
      expect(formatSize([0.116, 0.08, 0.1])).toBe('11.6 × 8.0 × 10.0 cm');
      expect(formatSize([1.2, 0.5, 0.3])).toBe('1.20 × 0.50 × 0.30 m');
      expect(formatSize([0.999, 0.5, 0.3])).toBe('99.9 × 50.0 × 30.0 cm');
    });

    it('数値：寸法・頂点の数・面の数・計算の時間', () => {
      expect(formatModel3dStats(model3dItem())).toBe(
        '11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms',
      );
      expect(
        formatModel3dStats(
          model3dItem({ vertex_count: 12345, face_count: 24680, elapsed_ms: 1500 }),
        ),
      ).toBe('11.6 × 8.0 × 10.0 cm / 頂点 12,345 / 面 24,680 / 1,500ms');
    });

    it('部品の数が 2 以上のときだけ知らせる', () => {
      expect(componentsWarning(1)).toBeNull();
      expect(componentsWarning(21)).toBe(
        '部品が 21 個に分かれています。つながっていない部品があります（離れた部品は浮いたままになります）。' +
          '意図したものでなければ、部品が重なるように台本を直してください',
      );
    });

    it('ダウンロードのファイル名（名前が空なら model3d-（ID）、使えない文字は「_」）', () => {
      expect(downloadFileName(model3dItem(), 'glb')).toBe('マグカップ.glb');
      expect(downloadFileName(model3dItem({ title: '' }), 'stl')).toBe('model3d-12.stl');
      expect(downloadFileName(model3dItem({ title: 'a\\b/c:d*e?f"g<h>i|j' }), 'glb')).toBe(
        'a_b_c_d_e_f_g_h_i_j.glb',
      );
    });

    it('ダウンロードのファイル名：制御文字も「_」にし、末尾の「.」・空白は取り除く（空になれば model3d-（ID））', () => {
      expect(downloadFileName(model3dItem({ title: 'a\u0000b\u001fc\u007fd' }), 'glb')).toBe(
        'a_b_c_d.glb',
      );
      expect(downloadFileName(model3dItem({ title: 'マグ\tカップ' }), 'glb')).toBe(
        'マグ_カップ.glb',
      );
      expect(downloadFileName(model3dItem({ title: 'マグカップ. . ' }), 'stl')).toBe(
        'マグカップ.stl',
      );
      expect(downloadFileName(model3dItem({ title: '...' }), 'glb')).toBe('model3d-12.glb');
      // 途中の「.」・空白は残す
      expect(downloadFileName(model3dItem({ title: 'v1.2 mug' }), 'glb')).toBe('v1.2 mug.glb');
    });
  });

  describe('台本を入力欄に写すときの確認', () => {
    const item = model3dItem();

    it('入力が空なら確認しない', () => {
      expect(shouldConfirmReplace({ title: '', script: '' }, item)).toBe(false);
    });

    it('入力中の内容があり、写す内容と違えば確認する', () => {
      expect(shouldConfirmReplace({ title: '', script: 'box()' }, item)).toBe(true);
      expect(shouldConfirmReplace({ title: '机', script: '' }, item)).toBe(true);
    });

    it('写す内容と同じなら確認しない', () => {
      expect(shouldConfirmReplace({ title: item.title, script: item.script }, item)).toBe(false);
    });
  });

  describe('エラーの文言', () => {
    it('「作る」の 400 は、API のメッセージを台本のエラーにする', () => {
      expect(
        toCreateErrorAction(new ApiError(400, 'x', { detail: '台本にエラーがあります：line 2' })),
      ).toEqual({
        scriptError: '台本にエラーがあります：line 2',
        sendError: null,
        refetchProject: false,
      });
    });

    it('「作る」の 403 は、プロジェクトを取り直す（文言は出さない）', () => {
      expect(toCreateErrorAction(new ApiError(403, 'x'))).toEqual({
        scriptError: null,
        sendError: null,
        refetchProject: true,
      });
    });

    it('「作る」の 503・そのほか・通信のエラー', () => {
      expect(toCreateErrorAction(new ApiError(503, 'x')).sendError).toBe(
        '3D モデルを作るサービスに接続できません',
      );
      expect(toCreateErrorAction(new ApiError(500, 'x')).sendError).toBe(
        '3D モデルを作れませんでした（500）',
      );
      expect(toCreateErrorAction(new TypeError('failed')).sendError).toBe(
        '3D モデルを作れませんでした（サーバーに接続できませんでした）',
      );
      expect(toCreateErrorAction(new ApiError(401, 'x'))).toEqual({
        scriptError: null,
        sendError: null,
        refetchProject: false,
      });
    });

    it('LLM 用の説明のコピーのエラー', () => {
      expect(toGuideCopyErrorMessage(new ApiError(503, 'x'))).toBe(
        '3D モデルを作るサービスに接続できません',
      );
      expect(toGuideCopyErrorMessage(new ApiError(500, 'x'))).toBe(
        'LLM 用の説明を取れませんでした（500）',
      );
      expect(toGuideCopyErrorMessage(new TypeError('failed'))).toBe(
        'LLM 用の説明を取れませんでした（サーバーに接続できませんでした）',
      );
      expect(toGuideCopyErrorMessage(new ClipboardError())).toBe(
        'クリップボードに写せませんでした',
      );
      expect(toGuideCopyErrorMessage(new ApiError(401, 'x'))).toBeNull();
    });

    it('名前の変更・削除のエラー', () => {
      expect(
        toOperationErrorMessage(
          new ApiError(404, 'x', { detail: '3D モデルが見つかりません' }),
          '削除',
        ),
      ).toBe('3D モデルが見つかりません');
      expect(toOperationErrorMessage(new ApiError(500, 'x'), '保存')).toBe(
        '保存できませんでした（500）',
      );
      expect(toOperationErrorMessage(new TypeError('x'), '削除')).toBe(
        '削除できませんでした（サーバーに接続できませんでした）',
      );
      expect(toOperationErrorMessage(new ApiError(401, 'x'), '削除')).toBeNull();
    });
  });
});
