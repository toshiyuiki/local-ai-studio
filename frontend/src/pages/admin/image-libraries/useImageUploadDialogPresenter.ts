import { useEffect, useRef, useState } from 'react';
import { createLibraryImage } from '../../../services/admin/imageLibrariesApi';
import {
  IMAGE_UPLOAD_MESSAGES,
  createThrottledRefresh,
  isTooManyFiles,
  sendableCandidates,
  toUploadCandidates,
  uploadFailureText,
  uploadProgressText,
  uploadSequentially,
  type UploadCandidate,
  type UploadFailure,
  type UploadSummary,
} from '../../../services/admin/imageUpload';
import { IMAGE_FILE_ACCEPT, readFileAsBase64 } from '../../../services/images/imageFile';
import type { ImageUploadDialogProps } from './imageUploadDialogProps';
import type { ImageUploadDialogViewProps } from './ImageUploadDialogView';
import { formatImageBytes } from './libraryImages';

/** 送った結果（送る前は null） */
type UploadResult = Pick<UploadSummary, 'done' | 'total' | 'failures' | 'aborted'> & {
  /** 送り終えたか（中止・最後まで送ったとき） */
  finished: boolean;
};

// 画像の追加のダイアログの Presenter（16_screen_image_search.md の「3.」の「画像の追加」）
export function useImageUploadDialogPresenter({
  libraryId,
  onClose,
  onUploaded,
  onFinished,
}: ImageUploadDialogProps): { viewProps: ImageUploadDialogViewProps } {
  const [candidates, setCandidates] = useState<UploadCandidate[]>([]);
  const [tooMany, setTooMany] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  // 送っている間かと、中止を押したか（描画を待たずに、次の1枚を送る前に確かめるため ref にする）
  const uploadingRef = useRef(false);
  const stopRef = useRef(false);

  // ダイアログが消えたら（画面を離れたなど）、送っている1枚が終わったところで止める
  useEffect(() => {
    return () => {
      stopRef.current = true;
    };
  }, []);

  const sendable = sendableCandidates(candidates);

  function selectFiles(files: File[]) {
    if (uploadingRef.current || files.length === 0) return;
    setResult(null);
    // 一度に選べる数を超えたら、どれも送らない
    if (isTooManyFiles(files)) {
      setTooMany(true);
      setCandidates([]);
      return;
    }
    setTooMany(false);
    setCandidates(toUploadCandidates(files));
  }

  async function upload() {
    if (uploadingRef.current || sendable.length === 0) return;
    uploadingRef.current = true;
    stopRef.current = false;
    setUploading(true);
    setStopping(false);
    setResult({ done: 0, total: sendable.length, failures: [], aborted: false, finished: false });
    // 登録できたファイル。送り終えたら候補から外し、もう一度「登録する」を押したときに、
    // 失敗したもの・送っていないものだけを送る（登録済みの画像を送り直して 409 にしないため）
    const registeredKeys = new Set<number>();
    // 登録した画像（待機中）を一覧に出し、取り直しを始める。取り直しは間引く（最初の 1 枚ですぐ、そのあとは 3 秒に 1 回まで）
    const refresh = createThrottledRefresh(onUploaded);
    try {
      const summary = await uploadSequentially(candidates, {
        send: async (candidate) => {
          const data = await readFileAsBase64(candidate.file);
          await createLibraryImage(libraryId, { name: candidate.name, data });
          registeredKeys.add(candidate.key);
        },
        shouldStop: () => stopRef.current,
        onProgress: (progress, succeeded) => {
          setResult({ ...progress, finished: false });
          if (succeeded) refresh.request();
        },
      });
      // 間引いた分を取り直してから、ダイアログを閉じる
      refresh.flush();
      setResult({ ...summary, finished: true });
      if (summary.failures.length === 0 && !summary.aborted) onFinished(summary.succeeded);
    } finally {
      // 途中で例外になったときも、間引いた分を取り直す（取り直していれば何もしない）
      refresh.flush();
      if (registeredKeys.size > 0) {
        setCandidates((current) =>
          current.filter((candidate) => !registeredKeys.has(candidate.key)),
        );
      }
      uploadingRef.current = false;
      setUploading(false);
      setStopping(false);
    }
  }

  const failures: readonly UploadFailure[] = result?.failures ?? [];

  return {
    viewProps: {
      accept: IMAGE_FILE_ACCEPT,
      files: candidates.map((candidate) => ({
        key: candidate.key,
        name: candidate.name,
        size: formatImageBytes(candidate.byteSize),
        problem: candidate.problem,
      })),
      tooManyMessage: tooMany ? IMAGE_UPLOAD_MESSAGES.tooMany : null,
      progress: result ? uploadProgressText(result) : null,
      abortedMessage: result?.finished && result.aborted ? IMAGE_UPLOAD_MESSAGES.aborted : null,
      failures: result?.finished
        ? failures.map((failure) => ({ key: failure.key, text: uploadFailureText(failure) }))
        : [],
      uploading,
      stopping,
      canSubmit: !uploading && sendable.length > 0,
      onFilesSelected: selectFiles,
      onSubmit: () => void upload(),
      onStop: () => {
        if (!uploadingRef.current) return;
        stopRef.current = true;
        setStopping(true);
      },
      // 送っている間は閉じない（「中止」で止める）
      onCancel: () => {
        if (!uploadingRef.current) onClose();
      },
    },
  };
}
