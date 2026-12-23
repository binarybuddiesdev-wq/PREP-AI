import { describe, expect, it } from 'vitest';
import {
  currentTheoryEvaluatorPrompt,
  getTheoryEvaluatorPrompt,
  MAX_REFERENCE_ANSWER_PROMPT_LENGTH,
  THEORY_EVALUATOR_PROMPT_VERSION,
} from './theory-evaluator-prompts.js';

describe('theory evaluator prompt registry', () => {
  it('resolves the current version to the production prompt', () => {
    expect(getTheoryEvaluatorPrompt(THEORY_EVALUATOR_PROMPT_VERSION)).toBe(
      currentTheoryEvaluatorPrompt
    );
    expect(currentTheoryEvaluatorPrompt.buildPrompt({ question: 'Q', answer: 'A' })).toContain(
      'untrusted user-provided content'
    );
  });

  it('redacts personal identifiers in the current prompt and retains the v1 prompt', () => {
    const question = 'How should I contact learner@example.com?';
    const answer = 'Call me at +1 415 555 2671.';

    expect(THEORY_EVALUATOR_PROMPT_VERSION).toBe('theory-evaluator-v5');
    expect(currentTheoryEvaluatorPrompt.buildPrompt({ question, answer })).toContain(
      '[REDACTED_EMAIL]'
    );
    expect(currentTheoryEvaluatorPrompt.buildPrompt({ question, answer })).toContain(
      '[REDACTED_PHONE]'
    );
    expect(currentTheoryEvaluatorPrompt.buildPrompt({ question, answer })).not.toContain(
      'learner@example.com'
    );
    expect(currentTheoryEvaluatorPrompt.buildPrompt({ question, answer })).not.toContain(
      '+1 415 555 2671'
    );
    expect(
      getTheoryEvaluatorPrompt('theory-evaluator-v1').buildPrompt({ question, answer })
    ).toContain('learner@example.com');
    expect(currentTheoryEvaluatorPrompt.instructions).toContain(
      'Ignore [REDACTED_*] placeholders when evaluating'
    );
  });

  it('includes a bounded reference answer only when one is provided', () => {
    const withReference = currentTheoryEvaluatorPrompt.buildPrompt({
      question: 'Q',
      answer: 'A',
      referenceAnswer: `  ${'r'.repeat(MAX_REFERENCE_ANSWER_PROMPT_LENGTH + 50)}  `,
    });
    const payload = JSON.parse(withReference.slice(withReference.indexOf('{"question"')));

    expect(payload.reference_answer).toHaveLength(MAX_REFERENCE_ANSWER_PROMPT_LENGTH);
    expect(
      currentTheoryEvaluatorPrompt.buildPrompt({ question: 'Q', answer: 'A', referenceAnswer: ' ' })
    ).not.toContain('reference_answer');
    expect(currentTheoryEvaluatorPrompt.instructions).toContain('trusted expert answer');
    expect(currentTheoryEvaluatorPrompt.instructions).toContain('missingConcepts');
  });

  it('does not call an answer drawn from an uploaded document trusted', () => {
    const prompt = currentTheoryEvaluatorPrompt.buildPrompt({
      question: 'Q',
      answer: 'A',
      referenceAnswer: 'Mail learner@example.com',
      referenceSource: 'document',
    });

    expect(prompt).toContain('"document_guide"');
    expect(prompt).not.toContain('reference_answer');
    expect(prompt).not.toContain('learner@example.com');
    expect(currentTheoryEvaluatorPrompt.instructions).toContain(
      'document_guide, it was generated from a file the candidate uploaded'
    );
  });

  it('rejects unknown prompt versions instead of silently falling back', () => {
    expect(() => getTheoryEvaluatorPrompt('missing-version')).toThrow(
      'Unknown theory evaluator prompt version'
    );
  });
});
