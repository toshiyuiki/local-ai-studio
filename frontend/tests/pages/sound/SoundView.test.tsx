import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SoundFormView, { type SoundFormViewProps } from '../../../src/pages/sound/SoundFormView';
import {
  JAPANESE_WARNING,
  NO_ERRORS,
  SECONDS_RANGE,
  SETTINGS_HINT,
  SOUND_PROMPT_EXAMPLES,
  STEPS_RANGE,
} from '../../../src/pages/sound/soundForm';
import type { SoundGenerationItem } from '../../../src/pages/sound/soundGenerationList';
import SoundGenerationListView, {
  type SoundGenerationListViewProps,
} from '../../../src/pages/sound/SoundGenerationListView';
import { SOUND_LICENSE_NOTICE } from '../../../src/pages/sound/soundLicense';
import SoundView from '../../../src/pages/sound/SoundView';

function formProps(overrides: Partial<SoundFormViewProps> = {}): SoundFormViewProps {
  return {
    sendError: null,
    values: { prompt: '', negativePrompt: '', seconds: '0.5', steps: '25', seed: '' },
    examples: SOUND_PROMPT_EXAMPLES,
    warnings: { prompt: null, negativePrompt: null },
    errors: NO_ERRORS,
    secondsRange: SECONDS_RANGE,
    stepsRange: STEPS_RANGE,
    hint: SETTINGS_HINT,
    submitting: false,
    scrollRequest: 0,
    onFieldChange: vi.fn(),
    onExampleSelect: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
}

const ITEM: SoundGenerationItem = {
  id: 7,
  status: 'completed',
  statusText: '完了',
  statusTone: 'success',
  prompt: 'three knocks on a wooden door',
  summary: '3.0 秒 / ステップ 25 / シード 42',
  createdAt: '2026-12-05 10:00',
  audio: { src: '/api/projects/1/sound-generations/7/audio', fileName: 'sound-7.flac' },
  canCancel: false,
  canReuse: true,
};

function listProps(
  overrides: Partial<SoundGenerationListViewProps> = {},
): SoundGenerationListViewProps {
  return {
    status: null,
    items: [ITEM],
    message: null,
    busyId: null,
    emptyMessage: 'まだ効果音を生成していません',
    onReload: vi.fn(),
    onCancel: vi.fn(),
    onReuse: vi.fn(),
    onDelete: vi.fn(),
    confirm: null,
    ...overrides,
  };
}

describe('SoundFormView', () => {
  it('入力欄と目安の文言を出し、入力・選択で props の関数を呼ぶ', async () => {
    const props = formProps();
    const user = userEvent.setup();
    render(<SoundFormView {...props} />);

    expect(screen.getByText(SETTINGS_HINT)).toBeInTheDocument();
    expect(screen.getByLabelText('長さ（秒）')).toHaveValue(0.5);
    expect(screen.getByLabelText('長さ（秒）')).toHaveAttribute('step', '0.1');
    expect(screen.getByLabelText('長さ（秒）')).toHaveAttribute('min', '0.1');
    expect(screen.getByLabelText('長さ（秒）')).toHaveAttribute('max', '10');
    expect(screen.getByLabelText('ステップ')).toHaveValue(25);
    expect(screen.getByLabelText('シード')).toHaveValue(null);

    await user.type(screen.getByLabelText('作りたい音（英語）'), 'a');
    expect(props.onFieldChange).toHaveBeenCalledWith('prompt', 'a');
    await user.type(screen.getByLabelText('除きたい音（英語）'), 'm');
    expect(props.onFieldChange).toHaveBeenCalledWith('negativePrompt', 'm');
    await user.type(screen.getByLabelText('長さ（秒）'), '5');
    expect(props.onFieldChange).toHaveBeenCalledWith('seconds', '0.55');
    await user.type(screen.getByLabelText('シード'), '7');
    expect(props.onFieldChange).toHaveBeenCalledWith('seed', '7');

    await user.click(screen.getByRole('button', { name: '生成する' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('例をボタンで並べ、押すと props の関数を呼ぶ', async () => {
    const props = formProps();
    const user = userEvent.setup();
    render(<SoundFormView {...props} />);

    for (const example of SOUND_PROMPT_EXAMPLES) {
      expect(screen.getByRole('button', { name: example })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'footsteps walking on gravel' }));
    expect(props.onExampleSelect).toHaveBeenCalledWith('footsteps walking on gravel');
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('日本語の注意を、その欄の説明として出す', () => {
    const { rerender } = render(<SoundFormView {...formProps()} />);
    expect(screen.queryByText(JAPANESE_WARNING)).not.toBeInTheDocument();

    rerender(
      <SoundFormView
        {...formProps({ warnings: { prompt: JAPANESE_WARNING, negativePrompt: JAPANESE_WARNING } })}
      />,
    );
    expect(screen.getAllByText(JAPANESE_WARNING)).toHaveLength(2);
    expect(screen.getByLabelText('作りたい音（英語）')).toHaveAccessibleDescription(
      JAPANESE_WARNING,
    );
    expect(screen.getByLabelText('除きたい音（英語）')).toHaveAccessibleDescription(
      JAPANESE_WARNING,
    );
  });

  it('確認の理由を項目の下に出し、送信のエラーを入力欄の上に出す', () => {
    render(
      <SoundFormView
        {...formProps({
          sendError: '生成の待ちは 3 件までです。終わるまで待ってください',
          errors: {
            ...NO_ERRORS,
            prompt: '作りたい音を入力してください',
            steps: 'ステップは 10〜50 の整数で入力してください',
          },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('生成の待ちは 3 件までです');
    expect(screen.getByLabelText('作りたい音（英語）')).toHaveAccessibleDescription(
      '作りたい音を入力してください',
    );
    expect(screen.getByLabelText('ステップ')).toHaveAccessibleDescription(
      'ステップは 10〜50 の整数で入力してください',
    );
  });

  it('送っている間は「生成する」を押せない', () => {
    render(<SoundFormView {...formProps({ submitting: true })} />);
    expect(screen.getByRole('button', { name: '生成する' })).toBeDisabled();
  });

  it('スクロールの合図が変わったら、入力欄までスクロールする', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(<SoundFormView {...formProps()} />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<SoundFormView {...formProps({ scrollRequest: 1 })} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});

describe('SoundGenerationListView', () => {
  it('完了の生成：再生（押すまで読み込まない）・ダウンロード・同じ設定で入力・削除', async () => {
    const props = listProps();
    const user = userEvent.setup();
    const { container } = render(<SoundGenerationListView {...props} />);

    const item = within(screen.getByRole('list')).getByRole('listitem');
    expect(within(item).getByText('完了')).toHaveClass('sound-generation__status', 'text-success');
    expect(item).toHaveTextContent('2026-12-05 10:00');
    expect(item).toHaveTextContent('three knocks on a wooden door');
    expect(item).toHaveTextContent('3.0 秒 / ステップ 25 / シード 42');

    const audio = container.querySelector('audio');
    expect(audio).toHaveAttribute('src', '/api/projects/1/sound-generations/7/audio');
    expect(audio).toHaveAttribute('preload', 'none');
    expect(audio).toHaveAttribute('controls');

    const download = within(item).getByRole('link', { name: 'ダウンロード' });
    expect(download).toHaveAttribute('href', '/api/projects/1/sound-generations/7/audio');
    expect(download).toHaveAttribute('download', 'sound-7.flac');
    expect(within(item).queryByRole('button', { name: '取り消す' })).not.toBeInTheDocument();

    await user.click(within(item).getByRole('button', { name: '同じ設定で入力' }));
    expect(props.onReuse).toHaveBeenCalledWith(7);
    await user.click(within(item).getByRole('button', { name: '削除' }));
    expect(props.onDelete).toHaveBeenCalledWith(7);
  });

  it('待ち・生成中の生成は「取り消す」だけを出す（再生・ダウンロードはない）。送っている間は押せない', async () => {
    const running: SoundGenerationItem = {
      ...ITEM,
      id: 8,
      status: 'running',
      statusText: '生成中（38秒）',
      statusTone: 'warning',
      audio: null,
      canCancel: true,
      canReuse: false,
    };
    const props = listProps({ items: [running] });
    const user = userEvent.setup();
    const { container, rerender } = render(<SoundGenerationListView {...props} />);

    expect(screen.getByText('生成中（38秒）')).toBeInTheDocument();
    expect(container.querySelector('audio')).toBeNull();
    expect(screen.queryByRole('link', { name: 'ダウンロード' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '同じ設定で入力' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取り消す' }));
    expect(props.onCancel).toHaveBeenCalledWith(8);

    rerender(<SoundGenerationListView {...props} busyId={8} />);
    expect(screen.getByRole('button', { name: '取り消す' })).toBeDisabled();
  });

  it('生成がないとき・読み込み中・読み込みのエラー（再読み込み）', async () => {
    const props = listProps({ items: [] });
    const user = userEvent.setup();
    const { rerender } = render(<SoundGenerationListView {...props} />);
    expect(screen.getByText('まだ効果音を生成していません')).toBeInTheDocument();

    rerender(<SoundGenerationListView {...props} status={{ kind: 'loading' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');

    rerender(
      <SoundGenerationListView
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
      <SoundGenerationListView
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

describe('SoundView', () => {
  it('見出し・入力欄・一覧と、一番下にライセンスの説明（本文へのリンクは新しいタブ）', () => {
    render(
      <SoundView
        title="効果音"
        form={formProps()}
        list={listProps()}
        license={SOUND_LICENSE_NOTICE}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: '効果音' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '入力' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '生成の一覧' })).toBeInTheDocument();

    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent(
      '効果音は Stable Audio Open 1.0 で作っています。Powered by Stability AI',
    );
    expect(footer).toHaveTextContent(
      'This Stability AI Model is licensed under the Stability AI Community License, Copyright © Stability AI Ltd. All Rights Reserved.',
    );
    const link = within(footer).getByRole('link', { name: 'Stability AI Community License' });
    expect(link).toHaveAttribute(
      'href',
      'https://huggingface.co/Comfy-Org/stable-audio-open-1.0/blob/main/LICENSE.md',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
