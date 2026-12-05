import type { IPdfSource } from '@/core';

export interface IPdfDocumentManagerProps {
  sources: IPdfSource[];
  isLoading: boolean;
  listError: string | null;
  isUploading: boolean;
  uploadFileName: string | null;
  uploadError: string | null;
  validationError: string | null;
  reindexingId: string | null;
  deletingId: string | null;
  confirmingDeleteId: string | null;
  actionError: string | null;
  onFilesSelected: (file: File) => void;
  onUpload: () => void;
  onRetryUpload: () => void;
  onRetryList: () => void;
  onReindex: (pdfId: string) => void;
  onRequestDelete: (pdfId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}
