import Icon from '../ui/Icon';

// 効果音・ボイスの生成の一覧で共通の、音の再生とダウンロード（06_frontend_architecture.md の「11.」の②。
// 19_screen_sound.md・1A_screen_voice.md の「3.」の「生成の一覧」）

/** 完了した生成の音 */
export type GenerationAudioSource = {
  /** 音のアドレス（<audio> と <a download> で使う） */
  src: string;
  /** 保存するファイル名（<a download>） */
  fileName: string;
};

/** 音の再生（押すまで読み込まない） */
export function GenerationAudioPlayer({
  audio,
  className,
  label,
}: {
  audio: GenerationAudioSource;
  /** `sound-generation__audio` など */
  className: string;
  /** 再生の欄の名前（説明・文章。「… を再生」と読み上げる） */
  label: string;
}) {
  // 押すまで読み込まない（preload="none"）
  return (
    <audio
      className={className}
      controls
      preload="none"
      src={audio.src}
      aria-label={`${label} を再生`}
    />
  );
}

/** 音のダウンロード（ボタンの見た目のリンク） */
export function GenerationAudioDownload({ audio }: { audio: GenerationAudioSource }) {
  return (
    <a className="button" href={audio.src} download={audio.fileName}>
      <Icon name="download" />
      ダウンロード
    </a>
  );
}
