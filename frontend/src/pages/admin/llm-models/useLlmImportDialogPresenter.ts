import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  MODEL_NAME_RULE_MESSAGE,
  suggestModelName,
  validateImportModelName,
} from '../../../services/admin/llmImportName';
import { importLlmFile } from '../../../services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminLlmModel } from '../../../services/admin/types';
import type { LlmImportDialogViewProps } from './LlmImportDialogView';

type Options = {
  /** 取り込むファイルの名前 */
  fileName: string;
  /** 閉じる（キャンセル・Esc キー。取り込みの途中は呼ばない） */
  onClose: () => void;
  /** 取り込めたとき */
  onImported: (model: AdminLlmModel) => void;
};

// 取り込みのダイアログの Presenter（12_screen_chat.md の「8.」）
export function useLlmImportDialogPresenter({ fileName, onClose, onImported }: Options): {
  viewProps: LlmImportDialogViewProps;
} {
  const queryClient = useQueryClient();
  // ファイル名から作った案を入れておく
  const [modelName, setModelName] = useState(() => suggestModelName(fileName));
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: importLlmFile,
    onSuccess: (model) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.llmModels });
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.llmImports });
      onImported(model);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        // 入力の決まりは画面でも確かめているので、ここに来るのは画面と backend の決まりが違うときだけ
        setNameError(MODEL_NAME_RULE_MESSAGE);
        return;
      }
      setErrorMessage(toMutationErrorMessage(error, '取り込み'));
      if (error instanceof ApiError && error.status === 404) {
        // ファイルが消されていたら、ファイルの一覧を取り直す
        void queryClient.invalidateQueries({ queryKey: adminQueryKeys.llmImports });
      }
    },
  });

  function submit() {
    if (mutation.isPending) return;
    const error = validateImportModelName(modelName);
    setNameError(error);
    if (error) return;
    setErrorMessage(null);
    mutation.mutate({ file_name: fileName, model_name: modelName });
  }

  return {
    viewProps: {
      fileName,
      modelName,
      nameError,
      errorMessage,
      submitting: mutation.isPending,
      canSubmit: modelName !== '' && !mutation.isPending,
      onModelNameChange: (value) => {
        setModelName(value);
        setNameError(undefined);
      },
      onSubmit: submit,
      // 取り込みの途中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
