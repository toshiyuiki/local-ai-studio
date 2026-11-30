import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  createDocument,
  deleteDocument,
  fetchDocuments,
  retryDocument,
} from '../../../services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { KnowledgeDocument } from '../../../services/admin/types';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import { readDocumentFile } from './documentFile';
import {
  deleteDocumentConfirmMessage,
  DOCUMENTS_POLL_INTERVAL_MS,
  hasInProgressDocuments,
  toDocumentRow,
  uploadResultText,
  type KnowledgeDocumentsSectionProps,
} from './knowledgeDocuments';
import type {
  DocumentUploadResult,
  KnowledgeDocumentsSectionViewProps,
} from './KnowledgeDocumentsSectionView';

// ナレッジの詳細の「文書」の区画の Presenter（13_screen_rag.md の「2.」の「文書の表」「文書の追加」）
export function useKnowledgeDocumentsPresenter({
  knowledgeBaseId,
}: KnowledgeDocumentsSectionProps): {
  viewProps: KnowledgeDocumentsSectionViewProps;
} {
  const queryClient = useQueryClient();
  const documentsQuery = useQuery({
    queryKey: adminQueryKeys.documents(knowledgeBaseId),
    queryFn: () => fetchDocuments(knowledgeBaseId),
    // 待機中・処理中の文書がある間だけ、3 秒ごとに取り直す（埋め込みの進み具合を表示するため）
    refetchInterval: (query) =>
      hasInProgressDocuments(query.state.data) ? DOCUMENTS_POLL_INTERVAL_MS : false,
  });
  const documents = documentsQuery.data ?? [];

  const [message, setMessage] = useState<FormMessage | null>(null);
  const [uploadResults, setUploadResults] = useState<DocumentUploadResult[]>([]);
  const [uploading, setUploading] = useState(false);
  // 送っている間に、もう一度選ばれても始めないための印（描画を待たずに確かめるため ref にする）
  const uploadingRef = useRef(false);
  const [deleting, setDeleting] = useState<KnowledgeDocument | null>(null);

  /** 文書の登録・削除のあと：文書の一覧と、ナレッジの情報（文書数）・一覧を取り直す */
  function refreshAfterDocumentChange() {
    // 前の部分が一致するため、このナレッジの詳細・文書と、ナレッジの一覧をまとめて取り直す
    return queryClient.invalidateQueries({ queryKey: adminQueryKeys.knowledgeBases });
  }

  const deleteMutation = useMutation({
    mutationFn: (document: KnowledgeDocument) => deleteDocument(knowledgeBaseId, document.id),
    onSuccess: async (_, document) => {
      setMessage(successMessage(`「${document.name}」を削除しました`));
      await refreshAfterDocumentChange();
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '削除')));
      // 文書がすでにない（404）ときなどに、今の一覧を表示する
      void documentsQuery.refetch();
    },
    onSettled: () => setDeleting(null),
  });

  const retryMutation = useMutation({
    mutationFn: (documentId: number) => retryDocument(knowledgeBaseId, documentId),
    onSuccess: async () => {
      // 待機中に戻った文書を表示し、取り直しを始める
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.documents(knowledgeBaseId) });
    },
    onError: (error) => {
      // 409（エラーでない文書）などは、API のメッセージを出し、今の一覧を取り直す
      setMessage(errorMessage(toMutationErrorMessage(error, 'やり直し')));
      void documentsQuery.refetch();
    },
  });

  /** 選んだファイルを1つずつ確かめて送る（並行には送らない）。1つが失敗しても、残りは続けて送る */
  async function uploadFiles(files: File[]) {
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    setMessage(null);
    setUploadResults([]);
    try {
      for (const [index, file] of files.entries()) {
        const append = (kind: DocumentUploadResult['kind'], reason: string | null) =>
          setUploadResults((current) => [
            ...current,
            { key: index, kind, text: uploadResultText(file.name, reason) },
          ]);
        const checked = await readDocumentFile(file);
        if (!checked.ok) {
          append('error', checked.reason);
          continue;
        }
        try {
          await createDocument(knowledgeBaseId, { name: checked.name, content: checked.content });
          append('success', null);
          // 登録した文書（待機中）を表に出し、取り直しを始める
          void refreshAfterDocumentChange();
        } catch (error) {
          append('error', toMutationErrorMessage(error, '登録'));
          // ログインの期限が切れた（401）ときは、ログイン画面へ移るので、残りは送らない
          if (error instanceof ApiError && error.status === 401) break;
        }
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  return {
    viewProps: {
      status: toLoadStatus(documentsQuery, '文書の一覧'),
      rows: documents.map(toDocumentRow),
      message,
      uploadResults,
      uploading,
      retrying: retryMutation.isPending,
      onReload: () => void documentsQuery.refetch(),
      onFilesSelected: (files) => void uploadFiles(files),
      onDelete: (documentId) => {
        const document = documents.find((d) => d.id === documentId);
        if (!document) return;
        setMessage(null);
        setDeleting(document);
      },
      onRetry: (documentId) => {
        if (retryMutation.isPending) return;
        setMessage(null);
        retryMutation.mutate(documentId);
      },
      confirm: deleting
        ? {
            title: '文書を削除する',
            message: deleteDocumentConfirmMessage(deleting.name),
            confirmLabel: '削除する',
            danger: true,
            busy: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutate(deleting),
            onCancel: () => {
              if (!deleteMutation.isPending) setDeleting(null);
            },
          }
        : null,
    },
  };
}
