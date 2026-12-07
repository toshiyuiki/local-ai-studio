import { useEffect, useRef } from 'react';
import Button from '../../components/ui/Button';
import Form from '../../components/ui/Form';
import Icon from '../../components/ui/Icon';
import ManualCopyDialog from '../../components/ui/ManualCopyDialog';
import Message from '../../components/ui/Message';
import TextAreaField from '../../components/ui/TextAreaField';
import TextField from '../../components/ui/TextField';
import type { ScriptForm, ScriptFormErrors } from './model3dModel';

/** 台本の区画の上に出すお知らせ（コピーの結果） */
export type Model3dNotice = { kind: 'info' | 'error'; text: string };

export type Model3dScriptFormViewProps = {
  /** 使い方の説明 */
  help: string;
  /** コピーの結果のお知らせ（なければ null） */
  notice: Model3dNotice | null;
  values: ScriptForm;
  /** 項目の近くに出す確認の理由 */
  errors: ScriptFormErrors;
  /** 台本の文字数（「1,234 / 20,000 文字」） */
  scriptLength: string;
  /** 送っている間か（「作る」を「作っています…」にして押せなくする） */
  submitting: boolean;
  /** LLM 用の説明を取っている間か（「LLM 用の説明をコピー」を押せなくする） */
  copyingGuide: boolean;
  /** 台本のエラー（400。警告の色で出し、横に「コピー」を置く。なければ null） */
  scriptError: string | null;
  /** そのほかの「作る」のエラー（なければ null） */
  sendError: string | null;
  /** 区画までスクロールする合図（値が変わるたびにスクロールする。0 ならしない） */
  scrollRequest: number;
  /** クリップボードに写せなかった文（手でコピーするダイアログを出す。なければ null） */
  manualCopyText: string | null;
  onManualCopyClose: () => void;
  onTitleChange: (value: string) => void;
  onScriptChange: (value: string) => void;
  onSubmit: () => void;
  onCopyGuide: () => void;
  onCopyScriptError: () => void;
};

// 3D モデルの台本の区画の表示（18_screen_model3d.md の「3.」の「台本の区画」）
export default function Model3dScriptFormView(props: Model3dScriptFormViewProps) {
  // 「台本を入力欄に写す」のときに、区画までスクロールする（表示のための DOM の操作）
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.scrollRequest > 0) {
      sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [props.scrollRequest]);

  return (
    <section ref={sectionRef} className="model3d-script" aria-label="台本の入力">
      <Form onSubmit={() => !props.submitting && props.onSubmit()}>
        <div className="model3d-script__help">
          <p>{props.help}</p>
          <Button icon="content_copy" onClick={props.onCopyGuide} disabled={props.copyingGuide}>
            LLM 用の説明をコピー
          </Button>
        </div>
        {props.notice && <Message kind={props.notice.kind}>{props.notice.text}</Message>}
        <TextField
          label="名前"
          name="title"
          value={props.values.title}
          error={props.errors.title}
          onChange={(e) => props.onTitleChange(e.target.value)}
        />
        <TextAreaField
          label="台本"
          name="script"
          className="model3d-script__script"
          rows={12}
          wrap="off"
          spellCheck={false}
          value={props.values.script}
          error={props.errors.script}
          onChange={(e) => props.onScriptChange(e.target.value)}
        />
        <div className="model3d-script__footer">
          <span className="model3d-script__length">{props.scriptLength}</span>
          <Button type="submit" variant="primary" disabled={props.submitting}>
            {props.submitting ? '作っています…' : '作る'}
          </Button>
        </div>
        {props.scriptError && (
          <div className="model3d-script__error">
            <p role="alert" className="model3d-script__error-text">
              <Icon name="warning" className="model3d-script__error-icon" />
              <span>{props.scriptError}</span>
            </p>
            <Button icon="content_copy" onClick={props.onCopyScriptError}>
              コピー
            </Button>
          </div>
        )}
        {props.sendError && <Message kind="error">{props.sendError}</Message>}
      </Form>
      {props.manualCopyText !== null && (
        <ManualCopyDialog text={props.manualCopyText} onClose={props.onManualCopyClose} />
      )}
    </section>
  );
}
