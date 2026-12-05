import { describe, expect, it, vi } from 'vitest';
import { getPdfLimits, PDF_LIMIT_DEFAULTS } from './pdf-limits.js';

describe('getPdfLimits', () => {
  it('should fall back to the shared defaults when nothing is configured', () => {
    const config = { get: vi.fn((_key: string, fallback: number) => fallback) };

    expect(getPdfLimits(config as never)).toEqual(PDF_LIMIT_DEFAULTS);
  });

  it('should use configured values over the defaults', () => {
    const config = {
      get: vi.fn((key: string, fallback: number) => (key === 'PDF_MAX_PAGES' ? 12 : fallback)),
    };

    expect(getPdfLimits(config as never)).toMatchObject({
      maxPages: 12,
      maxFileBytes: PDF_LIMIT_DEFAULTS.maxFileBytes,
    });
  });
});
