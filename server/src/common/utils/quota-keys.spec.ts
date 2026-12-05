import { describe, expect, it } from 'vitest';
import {
  aiTokenQuotaKey,
  codingReviewQuotaKey,
  codingSolvedItemKey,
  codingSolvedQuotaKey,
  pdfUploadQuotaKey,
  theorySessionQuotaKey,
} from './quota-keys.js';

describe('quota keys', () => {
  it('should build the theory session key with and without the local-test suffix', () => {
    expect(theorySessionQuotaKey('u1', '2026-12-05', false)).toBe(
      'quota:u1:2026-12-05:theory_sessions'
    );
    expect(theorySessionQuotaKey('u1', '2026-12-05', true)).toBe(
      'quota:u1:2026-12-05:theory_sessions:local-test'
    );
  });

  it('should build the coding keys with and without the local-test suffix', () => {
    expect(codingSolvedQuotaKey('u1', '2026-12-05', false)).toBe('coding-solved:u1:2026-12-05');
    expect(codingSolvedQuotaKey('u1', '2026-12-05', true)).toBe(
      'coding-solved:u1:2026-12-05:local-test'
    );
    expect(codingSolvedItemKey('u1', 'p1', true)).toBe('coding-problem:u1:p1:local-test');
    expect(codingReviewQuotaKey('u1', '2026-12-05', false)).toBe('coding-reviews:u1:2026-12-05');
  });

  it('should build the PDF upload and AI token keys', () => {
    expect(pdfUploadQuotaKey('u1', '2026-12-05')).toBe('quota:u1:2026-12-05:pdf_uploads');
    expect(aiTokenQuotaKey('u1', '2026-12-05')).toBe('quota:u1:2026-12-05:ai_tokens');
  });
});
