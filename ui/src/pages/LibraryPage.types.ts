export interface IPdfContentState {
  sourceId: string | null;
  status: 'idle' | 'loading' | 'ready' | 'failed';
  url: string | null;
  error: string | null;
}
