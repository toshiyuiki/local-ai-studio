import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ImageGenerationFormViewProps } from '../../../src/pages/images/ImageGenerationFormView';
import ImageGenerationFormView from '../../../src/pages/images/ImageGenerationFormView';
import type { GenerationItem } from '../../../src/pages/images/imageGenerationList';
import ImageGenerationListView, {
  type ImageGenerationListViewProps,
} from '../../../src/pages/images/ImageGenerationListView';
import {
  BATCH_SIZE_OPTIONS,
  IMAGE_FORM_RANGES,
  NO_ERRORS,
  SAMPLER_OPTIONS,
  SETTINGS_HINT,
  SIZE_OPTIONS,
} from '../../../src/pages/images/imageGenerationForm';
import ImagesView from '../../../src/pages/images/ImagesView';

function formProps(
  overrides: Partial<ImageGenerationFormViewProps> = {},
): ImageGenerationFormViewProps {
  return {
    notice: null,
    sendError: null,
    values: {
      prompt: '',
      negativePrompt: '',
      model: 'v1-5.safetensors',
      size: '512x512',
      sampler: 'lcm',
      steps: '4',
      cfg: '1.5',
      seed: '',
      batchSize: '1',
    },
    loras: [],
    modelOptions: ['v1-5.safetensors', 'sdxl.safetensors'],
    sizeOptions: SIZE_OPTIONS,
    samplerOptions: SAMPLER_OPTIONS,
    batchSizeOptions: BATCH_SIZE_OPTIONS,
    showAddLora: true,
    canAddLora: true,
    errors: { prompt: null, negativePrompt: null, steps: null, cfg: null, seed: null },
    ranges: IMAGE_FORM_RANGES,
    hint: SETTINGS_HINT,
    submitting: false,
    scrollRequest: 0,
    onFieldChange: vi.fn(),
    onLoraAdd: vi.fn(),
    onLoraNameChange: vi.fn(),
    onLoraStrengthChange: vi.fn(),
    onLoraRemove: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
}

const ITEM: GenerationItem = {
  id: 30,
  status: 'completed',
  statusText: '完了',
  statusTone: 'success',
  prompt: 'a cute cat',
  summary: 'v1-5.safetensors / LoRA なし / 512×512 / lcm・4 ステップ / CFG 1.5 / シード 42 / 2枚',
  createdAt: '2026-11-20 19:00',
  images: [
    { id: 101, src: '/api/projects/1/generated-images/101', alt: 'a cute cat' },
    { id: 102, src: '/api/projects/1/generated-images/102', alt: 'a cute cat' },
  ],
  canCancel: false,
  canReuse: true,
};

function listProps(
  overrides: Partial<ImageGenerationListViewProps> = {},
): ImageGenerationListViewProps {
  return {
    status: null,
    items: [ITEM],
    message: null,
    busyId: null,
    emptyMessage: 'まだ画像を生成していません',
    onReload: vi.fn(),
    onCancel: vi.fn(),
    onReuse: vi.fn(),
    onDelete: vi.fn(),
    confirm: null,
    ...overrides,
  };
}

describe('ImageGenerationFormView', () => {
  it('入力欄と目安の文言を出し、入力・選択で props の関数を呼ぶ', async () => {
    const props = formProps();
    const user = userEvent.setup();
    render(<ImageGenerationFormView {...props} />);

    expect(screen.getByText(SETTINGS_HINT)).toBeInTheDocument();
    expect(screen.getByLabelText('モデル')).toHaveValue('v1-5.safetensors');
    expect(screen.getByLabelText('サイズ')).toHaveValue('512x512');
    expect(screen.getByLabelText('サンプラー')).toHaveValue('lcm');
    expect(screen.getByLabelText('ステップ')).toHaveValue(4);
    expect(screen.getByLabelText('CFG')).toHaveValue(1.5);
    expect(screen.getByLabelText('シード')).toHaveValue(null);
    expect(screen.getByLabelText('枚数')).toHaveValue('1');

    await user.type(screen.getByLabelText('プロンプト'), 'a');
    expect(props.onFieldChange).toHaveBeenCalledWith('prompt', 'a');
    await user.selectOptions(screen.getByLabelText('モデル'), 'sdxl.safetensors');
    expect(props.onFieldChange).toHaveBeenCalledWith('model', 'sdxl.safetensors');
    await user.selectOptions(screen.getByLabelText('サイズ'), '768x512');
    expect(props.onFieldChange).toHaveBeenCalledWith('size', '768x512');
    await user.type(screen.getByLabelText('シード'), '7');
    expect(props.onFieldChange).toHaveBeenCalledWith('seed', '7');

    await user.click(screen.getByRole('button', { name: '生成する' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('確認の理由を項目の下に出し、送信のエラー・お知らせを入力欄の上に出す', () => {
    render(
      <ImageGenerationFormView
        {...formProps({
          notice: '使えなくなったモデル・LoRA は入力していません',
          sendError: '生成の待ちは 3 件までです。終わるまで待ってください',
          errors: { ...NO_ERRORS, prompt: 'プロンプトを入力してください' },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('生成の待ちは 3 件までです');
    expect(screen.getByRole('status')).toHaveTextContent(
      '使えなくなったモデル・LoRA は入力していません',
    );
    expect(screen.getByLabelText('プロンプト')).toHaveAccessibleDescription(
      'プロンプトを入力してください',
    );
  });

  it('送っている間は「生成する」を押せない', () => {
    render(<ImageGenerationFormView {...formProps({ submitting: true })} />);
    expect(screen.getByRole('button', { name: '生成する' })).toBeDisabled();
  });

  it('LoRA の行（選択・強さ・外す）と「LoRA を追加」', async () => {
    const props = formProps({
      loras: [
        {
          id: 5,
          name: 'lcm.safetensors',
          options: ['lcm.safetensors', 'style.safetensors'],
          strength: '1.0',
          nameError: null,
          strengthError: null,
        },
        {
          id: 6,
          name: 'lcm.safetensors',
          options: ['lcm.safetensors', 'style.safetensors'],
          strength: '3',
          nameError: '同じ LoRA を2回選ぶことはできません',
          strengthError: '強さは -2.0〜2.0 の数値で入力してください',
        },
      ],
    });
    const user = userEvent.setup();
    render(<ImageGenerationFormView {...props} />);

    expect(screen.getByLabelText('LoRA 1')).toHaveValue('lcm.safetensors');
    expect(screen.getByLabelText('LoRA 1 の強さ')).toHaveValue(1);
    expect(screen.getByLabelText('LoRA 2')).toHaveAccessibleDescription(
      '同じ LoRA を2回選ぶことはできません',
    );
    expect(screen.getByLabelText('LoRA 2 の強さ')).toHaveAccessibleDescription(
      '強さは -2.0〜2.0 の数値で入力してください',
    );

    await user.selectOptions(screen.getByLabelText('LoRA 2'), 'style.safetensors');
    expect(props.onLoraNameChange).toHaveBeenCalledWith(6, 'style.safetensors');
    await user.type(screen.getByLabelText('LoRA 1 の強さ'), '5');
    expect(props.onLoraStrengthChange).toHaveBeenCalledWith(5, '1.05');
    await user.click(screen.getByRole('button', { name: 'LoRA 1 を外す' }));
    expect(props.onLoraRemove).toHaveBeenCalledWith(5);
    await user.click(screen.getByRole('button', { name: 'LoRA を追加' }));
    expect(props.onLoraAdd).toHaveBeenCalledTimes(1);
  });

  it('3 行に達したら「LoRA を追加」を押せない。使える LoRA がなければ出さない', () => {
    const { rerender } = render(<ImageGenerationFormView {...formProps({ canAddLora: false })} />);
    expect(screen.getByRole('button', { name: 'LoRA を追加' })).toBeDisabled();

    rerender(<ImageGenerationFormView {...formProps({ showAddLora: false })} />);
    expect(screen.queryByRole('button', { name: 'LoRA を追加' })).not.toBeInTheDocument();
  });

  it('スクロールの合図が変わったら、入力欄までスクロールする', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(<ImageGenerationFormView {...formProps()} />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<ImageGenerationFormView {...formProps({ scrollRequest: 1 })} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});

describe('ImageGenerationListView', () => {
  it('完了の生成：画像（縮小・新しいタブで開く）・プロンプト・要約・日時と、同じ設定で入力・削除', async () => {
    const props = listProps();
    const user = userEvent.setup();
    render(<ImageGenerationListView {...props} />);

    const item = within(screen.getByRole('list')).getByRole('listitem');
    expect(item).toHaveTextContent('完了');
    expect(within(item).getByText('完了')).toHaveClass('image-generation__status', 'text-success');
    expect(item).toHaveTextContent('2026-11-20 19:00');
    expect(item).toHaveTextContent('a cute cat');
    expect(item).toHaveTextContent('512×512 / lcm・4 ステップ');
    const images = within(item).getAllByRole('img', { name: 'a cute cat' });
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute('src', '/api/projects/1/generated-images/101');
    expect(images[0]).toHaveAttribute('loading', 'lazy');
    const link = images[0].closest('a');
    expect(link).toHaveAttribute('href', '/api/projects/1/generated-images/101');
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(item).queryByRole('button', { name: '取り消す' })).not.toBeInTheDocument();

    await user.click(within(item).getByRole('button', { name: '同じ設定で入力' }));
    expect(props.onReuse).toHaveBeenCalledWith(30);
    await user.click(within(item).getByRole('button', { name: '削除' }));
    expect(props.onDelete).toHaveBeenCalledWith(30);
  });

  it('待ち・生成中の生成は「取り消す」だけを出す。送っている間は押せない', async () => {
    const running: GenerationItem = {
      ...ITEM,
      id: 31,
      status: 'running',
      statusText: '生成中（38秒）',
      images: [],
      canCancel: true,
      canReuse: false,
    };
    const props = listProps({ items: [running] });
    const user = userEvent.setup();
    const { rerender } = render(<ImageGenerationListView {...props} />);

    expect(screen.getByText('生成中（38秒）')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '同じ設定で入力' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取り消す' }));
    expect(props.onCancel).toHaveBeenCalledWith(31);

    rerender(<ImageGenerationListView {...props} busyId={31} />);
    expect(screen.getByRole('button', { name: '取り消す' })).toBeDisabled();
  });

  it('生成がないとき・読み込み中・読み込みのエラー（再読み込み）', async () => {
    const props = listProps({ items: [] });
    const user = userEvent.setup();
    const { rerender } = render(<ImageGenerationListView {...props} />);
    expect(screen.getByText('まだ画像を生成していません')).toBeInTheDocument();

    rerender(<ImageGenerationListView {...props} status={{ kind: 'loading' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');

    rerender(
      <ImageGenerationListView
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
      <ImageGenerationListView
        {...listProps({
          message: '生成中は削除できません。取り消してから削除してください',
          confirm: {
            title: '生成を削除する',
            message: 'この生成を削除します。画像も見られなくなります',
            confirmLabel: '削除する',
            onConfirm,
            onCancel: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('生成中は削除できません');
    const dialog = screen.getByRole('dialog', { name: '生成を削除する' });
    expect(dialog).toHaveTextContent('この生成を削除します。画像も見られなくなります');
    await user.click(within(dialog).getByRole('button', { name: '削除する' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('ImagesView', () => {
  it('使えるモデルがないときは、入力欄の場所に文言を出し、一覧は出す', () => {
    render(
      <ImagesView
        title="画像生成"
        form={null}
        formUnavailableMessage="このプロジェクトで使える画像生成モデルがありません。管理者に設定を依頼してください"
        list={listProps()}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: '画像生成' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'このプロジェクトで使える画像生成モデルがありません。管理者に設定を依頼してください',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '生成する' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '生成の一覧' })).toBeInTheDocument();
  });

  it('使えるモデルがあれば入力欄を出す', () => {
    render(
      <ImagesView
        title="画像生成"
        form={formProps()}
        formUnavailableMessage=""
        list={listProps()}
      />,
    );
    expect(screen.getByRole('region', { name: '入力' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '生成する' })).toBeInTheDocument();
  });
});
