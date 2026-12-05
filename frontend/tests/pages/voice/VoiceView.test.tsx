import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import VoiceFormView, { type VoiceFormViewProps } from '../../../src/pages/voice/VoiceFormView';
import {
  NO_ERRORS,
  NUMBER_NOTES,
  PITCH_RANGE,
  SETTINGS_HINT,
  SPEED_RANGE,
  STYLE_WEIGHT_RANGE,
  TEXT_NOTE,
} from '../../../src/pages/voice/voiceForm';
import type { VoiceGenerationItem } from '../../../src/pages/voice/voiceGenerationList';
import VoiceGenerationListView, {
  type VoiceGenerationListViewProps,
} from '../../../src/pages/voice/VoiceGenerationListView';
import { VOICE_LICENSE_NOTICE } from '../../../src/pages/voice/voiceLicense';
import VoiceView from '../../../src/pages/voice/VoiceView';

function formProps(overrides: Partial<VoiceFormViewProps> = {}): VoiceFormViewProps {
  return {
    sendError: null,
    values: {
      text: '',
      voice: 'jvnv-F1-jp',
      style: 'Neutral',
      speed: '1.0',
      styleWeight: '1.0',
      pitch: '1.0',
    },
    textLength: '0 / 300',
    textNote: TEXT_NOTE,
    errors: NO_ERRORS,
    voiceSelect: {
      kind: 'ready',
      voiceOptions: ['jvnv-F1-jp', 'jvnv-M1-jp'],
      styleOptions: ['Happy', 'Neutral'],
    },
    numbers: {
      speed: { ...SPEED_RANGE, note: NUMBER_NOTES.speed },
      styleWeight: { ...STYLE_WEIGHT_RANGE, note: NUMBER_NOTES.styleWeight },
      pitch: { ...PITCH_RANGE, note: NUMBER_NOTES.pitch },
    },
    step: 0.1,
    hint: SETTINGS_HINT,
    canSubmit: true,
    scrollRequest: 0,
    onFieldChange: vi.fn(),
    onVoiceChange: vi.fn(),
    onReloadVoices: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
}

const ITEM: VoiceGenerationItem = {
  id: 12,
  status: 'completed',
  statusText: '完了',
  statusTone: 'success',
  text: '本日の会議は午後三時からです。',
  summary: 'jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 1.0 / 高さ 1.0',
  createdAt: '2026-12-05 10:00',
  audio: {
    src: '/api/projects/1/voice-generations/12/audio',
    fileName: 'voice-12.flac',
    duration: '4.2 秒',
  },
  canCancel: false,
  canReuse: true,
};

function listProps(
  overrides: Partial<VoiceGenerationListViewProps> = {},
): VoiceGenerationListViewProps {
  return {
    status: null,
    items: [ITEM],
    message: null,
    busyId: null,
    emptyMessage: 'まだボイスを生成していません',
    onReload: vi.fn(),
    onCancel: vi.fn(),
    onReuse: vi.fn(),
    onDelete: vi.fn(),
    confirm: null,
    ...overrides,
  };
}

describe('VoiceFormView', () => {
  it('入力欄・文字数・説明・目安を出し、入力・選択で props の関数を呼ぶ', async () => {
    const props = formProps();
    const user = userEvent.setup();
    render(<VoiceFormView {...props} />);

    expect(screen.getByText('0 / 300')).toBeInTheDocument();
    expect(screen.getByText(TEXT_NOTE)).toBeInTheDocument();
    expect(screen.getByText(SETTINGS_HINT)).toBeInTheDocument();
    expect(screen.getByText(NUMBER_NOTES.speed)).toBeInTheDocument();
    expect(screen.getByText(NUMBER_NOTES.styleWeight)).toBeInTheDocument();
    expect(screen.getByText(NUMBER_NOTES.pitch)).toBeInTheDocument();
    expect(screen.getByLabelText('声')).toHaveValue('jvnv-F1-jp');
    expect(screen.getByLabelText('スタイル')).toHaveValue('Neutral');
    expect(screen.getByLabelText('速さ')).toHaveValue(1);
    expect(screen.getByLabelText('速さ')).toHaveAttribute('step', '0.1');
    expect(screen.getByLabelText('速さ')).toHaveAttribute('min', '0.5');
    expect(screen.getByLabelText('速さ')).toHaveAttribute('max', '2');
    expect(screen.getByLabelText('スタイルの強さ')).toHaveAttribute('max', '10');
    expect(screen.getByLabelText('声の高さ')).toHaveAttribute('min', '0.7');

    await user.type(screen.getByLabelText('文章'), 'あ');
    expect(props.onFieldChange).toHaveBeenCalledWith('text', 'あ');
    await user.selectOptions(screen.getByLabelText('声'), 'jvnv-M1-jp');
    expect(props.onVoiceChange).toHaveBeenCalledWith('jvnv-M1-jp');
    await user.selectOptions(screen.getByLabelText('スタイル'), 'Happy');
    expect(props.onFieldChange).toHaveBeenCalledWith('style', 'Happy');
    await user.type(screen.getByLabelText('声の高さ'), '5');
    expect(props.onFieldChange).toHaveBeenCalledWith('pitch', '1.05');

    await user.click(screen.getByRole('button', { name: '生成する' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('確認の理由を項目の下に出し、送信のエラーを入力欄の上に出す', () => {
    render(
      <VoiceFormView
        {...formProps({
          sendError: '声「x」が見つかりません',
          errors: {
            ...NO_ERRORS,
            text: '文章を入力してください',
            speed: '速さは 0.5〜2.0 の数で入力してください（小数第 1 位まで）',
          },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('声「x」が見つかりません');
    expect(screen.getByLabelText('文章')).toHaveAccessibleDescription('文章を入力してください');
    expect(screen.getByLabelText('速さ')).toHaveAccessibleDescription(
      '速さは 0.5〜2.0 の数で入力してください（小数第 1 位まで）',
    );
  });

  it('押せないときは「生成する」を押せず、Enter でも送らない', async () => {
    const props = formProps({ canSubmit: false });
    const user = userEvent.setup();
    render(<VoiceFormView {...props} />);

    expect(screen.getByRole('button', { name: '生成する' })).toBeDisabled();
    await user.type(screen.getByLabelText('速さ'), '{Enter}');
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('声の一覧の読み込み中は、選択欄を「読み込み中…」にして押せなくする', () => {
    render(
      <VoiceFormView {...formProps({ voiceSelect: { kind: 'loading' }, canSubmit: false })} />,
    );

    expect(screen.getByLabelText('声')).toBeDisabled();
    expect(screen.getByLabelText('スタイル')).toBeDisabled();
    expect(within(screen.getByLabelText('声')).getByRole('option')).toHaveTextContent(
      '読み込み中…',
    );
  });

  it('声がないときは、選択欄の代わりに知らせを出す', () => {
    render(
      <VoiceFormView
        {...formProps({
          voiceSelect: {
            kind: 'empty',
            message: '声のモデルがありません。管理者に、声のモデルを置くよう伝えてください',
          },
          canSubmit: false,
        })}
      />,
    );

    expect(screen.queryByLabelText('声')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('声のモデルがありません');
  });

  it('声の一覧を読めないときは、エラーと「再読み込み」を出す', async () => {
    const props = formProps({
      voiceSelect: { kind: 'error', message: '声の一覧を読み込めませんでした（503）' },
      canSubmit: false,
    });
    const user = userEvent.setup();
    render(<VoiceFormView {...props} />);

    expect(screen.queryByLabelText('声')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('声の一覧を読み込めませんでした（503）');
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReloadVoices).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('スクロールの合図が変わったら、入力欄までスクロールする', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(<VoiceFormView {...formProps()} />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<VoiceFormView {...formProps({ scrollRequest: 1 })} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});

describe('VoiceGenerationListView', () => {
  it('完了の生成：音の長さ・再生（押すまで読み込まない）・ダウンロード・同じ設定で入力・削除', async () => {
    const props = listProps();
    const user = userEvent.setup();
    const { container } = render(<VoiceGenerationListView {...props} />);

    const item = within(screen.getByRole('list')).getByRole('listitem');
    expect(within(item).getByText('完了')).toHaveClass('voice-generation__status', 'text-success');
    expect(item).toHaveTextContent('2026-12-05 10:00（4.2 秒）');
    expect(item).toHaveTextContent('本日の会議は午後三時からです。');
    expect(item).toHaveTextContent('jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 1.0 / 高さ 1.0');

    const audio = container.querySelector('audio');
    expect(audio).toHaveAttribute('src', '/api/projects/1/voice-generations/12/audio');
    expect(audio).toHaveAttribute('preload', 'none');
    expect(audio).toHaveAttribute('controls');

    const download = within(item).getByRole('link', { name: 'ダウンロード' });
    expect(download).toHaveAttribute('href', '/api/projects/1/voice-generations/12/audio');
    expect(download).toHaveAttribute('download', 'voice-12.flac');
    expect(within(item).queryByRole('button', { name: '取り消す' })).not.toBeInTheDocument();

    await user.click(within(item).getByRole('button', { name: '同じ設定で入力' }));
    expect(props.onReuse).toHaveBeenCalledWith(12);
    await user.click(within(item).getByRole('button', { name: '削除' }));
    expect(props.onDelete).toHaveBeenCalledWith(12);
  });

  it('待ち・生成中の生成は「取り消す」だけを出す（長さ・再生・ダウンロードはない）。送っている間は押せない', async () => {
    const running: VoiceGenerationItem = {
      ...ITEM,
      id: 13,
      status: 'running',
      statusText: '生成中（8秒）',
      statusTone: 'warning',
      audio: null,
      canCancel: true,
      canReuse: false,
    };
    const props = listProps({ items: [running] });
    const user = userEvent.setup();
    const { container, rerender } = render(<VoiceGenerationListView {...props} />);

    expect(screen.getByText('生成中（8秒）')).toBeInTheDocument();
    expect(screen.getByText('2026-12-05 10:00')).toBeInTheDocument();
    expect(container.querySelector('audio')).toBeNull();
    expect(screen.queryByRole('link', { name: 'ダウンロード' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '同じ設定で入力' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取り消す' }));
    expect(props.onCancel).toHaveBeenCalledWith(13);

    rerender(<VoiceGenerationListView {...props} busyId={13} />);
    expect(screen.getByRole('button', { name: '取り消す' })).toBeDisabled();
  });

  it('生成がないとき・読み込み中・読み込みのエラー（再読み込み）', async () => {
    const props = listProps({ items: [] });
    const user = userEvent.setup();
    const { rerender } = render(<VoiceGenerationListView {...props} />);
    expect(screen.getByText('まだボイスを生成していません')).toBeInTheDocument();

    rerender(<VoiceGenerationListView {...props} status={{ kind: 'loading' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');

    rerender(
      <VoiceGenerationListView
        {...props}
        status={{ kind: 'error', message: '生成の一覧を読み込めませんでした（500）' }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('生成の一覧を読み込めませんでした（500）');
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('一覧の上のエラーと、削除の確認のダイアログ', async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(
      <VoiceGenerationListView
        {...listProps({
          message: '生成中は削除できません。取り消してから削除してください',
          confirm: {
            title: '生成を削除する',
            message: 'この生成を削除します。音も聞けなくなります',
            confirmLabel: '削除する',
            onConfirm,
            onCancel: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('生成中は削除できません');
    const dialog = screen.getByRole('dialog', { name: '生成を削除する' });
    expect(dialog).toHaveTextContent('この生成を削除します。音も聞けなくなります');
    await user.click(within(dialog).getByRole('button', { name: '削除する' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('VoiceView', () => {
  it('見出し・入力欄・一覧と、一番下にライセンスの説明（リンクは新しいタブ）', () => {
    render(
      <VoiceView
        title="ボイス"
        form={formProps()}
        list={listProps()}
        license={VOICE_LICENSE_NOTICE}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'ボイス' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '入力' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '生成の一覧' })).toBeInTheDocument();

    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent(
      '声は Style-Bert-VITS2（AGPL-3.0）で作っています。BERT（ku-nlp/deberta-v2-large-japanese-char-wwm）と、声のモデル jvnv-F1-jp・jvnv-M1-jp（JVNV コーパスで学習したもの）は CC BY-SA 4.0 です。ほかの声のモデルを置いたときは、そのモデルのライセンスに従ってください。作った声を使うときも、声のモデルのライセンスに従ってください。',
    );
    const links: [string, string][] = [
      ['Style-Bert-VITS2', 'https://github.com/litagin02/Style-Bert-VITS2'],
      ['AGPL-3.0', 'https://www.gnu.org/licenses/agpl-3.0.html'],
      [
        'ku-nlp/deberta-v2-large-japanese-char-wwm',
        'https://huggingface.co/ku-nlp/deberta-v2-large-japanese-char-wwm',
      ],
      ['jvnv-F1-jp・jvnv-M1-jp', 'https://huggingface.co/litagin/style_bert_vits2_jvnv'],
      ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
    ];
    for (const [name, href] of links) {
      const link = within(footer).getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });
});
