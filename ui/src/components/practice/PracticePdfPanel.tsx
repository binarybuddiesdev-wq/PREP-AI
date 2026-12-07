import { RotateCw } from 'lucide-react';

import { PracticeDifficultyPicker } from './PracticeDifficultyPicker';
import type { IPracticePdfPanelProps } from './PracticePdfPanel.types';
import { RETRY_BUTTON_CLASS } from './practiceStyles';

export const MAX_PDF_SELECTION = 5;

const pageCountLabel = (pageCount: number | null) => {
  if (pageCount === null) return 'Page count unavailable';
  return `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`;
};

export const PracticePdfPanel = (props: IPracticePdfPanelProps) => {
  const { pdf, difficulty, onDifficultyChange } = props;
  const readySources = pdf.sources.filter((source) => source.status === 'ready');

  const renderSources = () => {
    if (pdf.isLoading) {
      return (
        <p role="status" className="text-sm text-[var(--dim)]">
          Loading your PDFs…
        </p>
      );
    }
    if (pdf.error) {
      return (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-[var(--danger-strong)]">{pdf.error}</p>
          <button type="button" className={RETRY_BUTTON_CLASS} onClick={pdf.onRetry}>
            <RotateCw aria-hidden="true" className="size-3.5" />
            Retry documents
          </button>
        </div>
      );
    }
    if (readySources.length === 0) {
      return (
        <div className="rounded-lg border border-dashed border-[var(--border2)] bg-[var(--surface)] p-4">
          <p className="text-sm font-medium text-[var(--text)]">No ready PDFs yet</p>
          <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
            Upload a document and wait for it to finish processing before starting PDF study.
          </p>
          <button
            type="button"
            onClick={pdf.onManage}
            className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-[var(--border2)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            Manage documents
          </button>
        </div>
      );
    }
    return (
      <ul aria-label="Ready study PDFs" className="flex flex-col gap-2">
        {readySources.map((source) => {
          const checked = pdf.selectedIds.includes(source.id);
          const atLimit = pdf.selectedIds.length >= MAX_PDF_SELECTION && !checked;
          const nextSelection = checked
            ? pdf.selectedIds.filter((id) => id !== source.id)
            : [...pdf.selectedIds, source.id];
          return (
            <li key={source.id}>
              <label
                className={`flex min-h-[52px] items-center gap-3 rounded-[10px] border px-3 py-2.5 transition ${checked ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]' : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border2)]'} ${atLimit ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={atLimit}
                  onChange={() => pdf.onSelectionChange(nextSelection)}
                  className="size-4 accent-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                />
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--red-bg)] text-[0.65rem] font-bold text-[var(--danger-strong)]"
                >
                  PDF
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium text-[var(--text)]">
                    {source.displayName}
                  </span>
                  <span className="text-[0.7rem] text-[var(--dim)]">
                    {pageCountLabel(source.pageCount)}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-h)]">Choose study sources</h2>
          <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
            Choose 1–5 ready PDFs to focus this session.
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-[var(--border2)] bg-[var(--surface)] px-2.5 py-1 text-xs tabular-nums text-[var(--text)]">
          {pdf.selectedIds.length} of {MAX_PDF_SELECTION} selected
        </span>
      </div>
      {renderSources()}
      <div>
        <p className="mb-2 text-xs font-medium text-[var(--dim)]">Difficulty</p>
        <PracticeDifficultyPicker
          difficulty={difficulty}
          variant="compact"
          onChange={onDifficultyChange}
        />
      </div>
    </div>
  );
};
