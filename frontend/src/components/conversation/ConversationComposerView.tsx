import type { KeyboardEvent } from 'react';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
import Form from '../ui/Form';
import Message from '../ui/Message';
import SelectField, { type SelectOption } from '../ui/SelectField';
import TextAreaField from '../ui/TextAreaField';
import { useAutoResizeTextArea } from '../ui/useAutoResizeTextArea';

/** メッセージの入力欄を自動で伸ばす最大の行数（それより多いときはスクロールする。17_screen_layout.md の「11.」） */
const MAX_INPUT_ROWS = 3;

/** ナレッジの選択欄（RAG の新しい会話のときだけ） */
export type KnowledgeBaseSelectProps = {
  /** 選択肢（プロジェクトで使えるナレッジ。値はナレッジの ID の文字列） */
  options: readonly SelectOption[];
  /** 選んでいるナレッジ（ID の文字列） */
  value: string;
  onChange: (value: string) => void;
};

export type ConversationComposerViewProps = {
  /** ナレッジの選択欄（出さなければ null か省略。RAG の新しい会話のときだけ出す） */
  knowledgeBase?: KnowledgeBaseSelectProps | null;
  /** モデルの選択肢（プロジェクトで許可している LLM） */
  models: readonly string[];
  /** 選んでいるモデル */
  model: string;
  /** 入力欄の内容 */
  input: string;
  /** 入力欄の近くに出すエラー（10000 文字を超えたときなど。なければ null） */
  inputError: string | null;
  /** 入力欄の上に出す送信のエラー（なければ null） */
  sendError: string | null;
  /** 送信を押せるか */
  canSend: boolean;
  /** 応答を作成中か（送信の代わりに停止を出す） */
  generating: boolean;
  onModelChange: (model: string) => void;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
};

/** Ctrl+Enter（Mac は ⌘+Enter）か。日本語の入力の確定中（isComposing）は除く */
function isSubmitShortcut(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  return (
    event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing
  );
}

// 入力欄（ナレッジ・モデルの選択・入力・送信・停止）の表示（チャット・RAG チャットで共通）。
// Enter は改行、Ctrl+Enter（Mac は ⌘+Enter）で送信する
export default function ConversationComposerView(props: ConversationComposerViewProps) {
  const textareaRef = useAutoResizeTextArea(props.input, MAX_INPUT_ROWS);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!isSubmitShortcut(event)) return;
    event.preventDefault();
    if (props.canSend) props.onSubmit();
  }

  return (
    <Form className="chat-composer" onSubmit={() => props.canSend && props.onSubmit()}>
      {props.sendError && <Message kind="error">{props.sendError}</Message>}
      {/* メッセージの入力欄（枠をなくし、箱に溶け込ませる。17_screen_layout.md の「11.」） */}
      <TextAreaField
        label="メッセージ"
        hideLabel
        ref={textareaRef}
        name="content"
        rows={1}
        value={props.input}
        error={props.inputError}
        placeholder="メッセージを入力"
        onChange={(e) => props.onInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {/* 下の行：左に選択欄、右にヒントと送信（作成中は停止） */}
      <div className="chat-composer__toolbar">
        {props.knowledgeBase && (
          <div className="chat-composer__select">
            <Icon name="menu_book" />
            <SelectField
              label="ナレッジ"
              hideLabel
              name="knowledge_base"
              options={props.knowledgeBase.options}
              value={props.knowledgeBase.value}
              onChange={(e) => props.knowledgeBase?.onChange(e.target.value)}
            />
          </div>
        )}
        <div className="chat-composer__select">
          <Icon name="smart_toy" />
          <SelectField
            label="モデル"
            hideLabel
            name="model"
            options={props.models.map((model) => ({ value: model, label: model }))}
            value={props.model}
            onChange={(e) => props.onModelChange(e.target.value)}
          />
        </div>
        <span className="chat-composer__spacer" />
        <span className="chat-composer__hint">
          <kbd>Ctrl</kbd>
          <kbd>Enter</kbd>
          で送信<small>（Mac は ⌘）</small>
        </span>
        {props.generating ? (
          <Button onClick={props.onStop} icon="stop">
            停止
          </Button>
        ) : (
          <Button type="submit" variant="primary" disabled={!props.canSend} icon="arrow_upward">
            送信
          </Button>
        )}
      </div>
    </Form>
  );
}
