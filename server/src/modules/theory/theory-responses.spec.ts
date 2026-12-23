import { describe, expect, it } from 'vitest';
import {
  findPdfReferenceAnswer,
  toPublicPdfQuestion,
  toPublicSession,
} from './theory-responses.js';

const stored = [{ id: 'q1', question: 'Why?', referenceAnswer: 'Because', citations: [] }];

describe('theory responses', () => {
  it('should never expose an expected answer on a session or question', () => {
    const session = { id: 's1', mode: 'pdf', pdfQuestions: stored, pdfDispatchClaimedAt: null };

    const exposed = JSON.stringify([toPublicSession(session), stored.map(toPublicPdfQuestion)]);

    expect(exposed).not.toContain('referenceAnswer');
    expect(exposed).not.toContain('Because');
    expect(exposed).toContain('Why?');
  });

  it.each([
    ['q1', 'Because'],
    ['q2', null],
  ])('should find the stored answer of %s for grading', (questionId, expected) => {
    expect(findPdfReferenceAnswer(stored, questionId)).toBe(expected);
  });

  it('should pass through values that are not questions', () => {
    expect(toPublicPdfQuestion('text')).toBe('text');
    expect(findPdfReferenceAnswer(null, 'q1')).toBeNull();
  });
});
