import type { IPdfSource } from '@/core';

export interface IPdfLibraryProps {
  sources: IPdfSource[];
  selectedSource: IPdfSource | null;
  isLoading: boolean;
  listError: string | null;
  contentUrl: string | null;
  contentLoading: boolean;
  contentError: string | null;
  initialPage?: number;
  onSelectSource: (pdfId: string) => void;
  onRetryList: () => void;
  onRetryContent: () => void;
  onDeleteSources?: (pdfIds: string[]) => Promise<boolean>;
  onBackToList?: () => void;
  deleteError?: string | null;
  isDeleting?: boolean;
}
