// The stored PDF questions carry the expected answers, which must never leave the server.
export const toPublicSession = <T extends object>(session: T) => {
  const {
    pdfQuestions: _pdfQuestions,
    pdfDispatchClaimedAt: _pdfDispatchClaimedAt,
    ...publicSession
  } = session as T & { pdfQuestions?: unknown; pdfDispatchClaimedAt?: unknown };
  return publicSession;
};

export const toPublicPdfQuestion = (question: unknown): unknown => {
  if (typeof question !== 'object' || question === null) return question;
  const { referenceAnswer: _referenceAnswer, ...publicQuestion } = question as Record<
    string,
    unknown
  >;
  return publicQuestion;
};

export const findPdfReferenceAnswer = (
  pdfQuestions: unknown,
  questionId: string
): string | null => {
  if (!Array.isArray(pdfQuestions)) return null;
  const match = pdfQuestions.find(
    (question): question is { id: string; referenceAnswer?: unknown } =>
      typeof question === 'object' &&
      question !== null &&
      'id' in question &&
      question.id === questionId
  );
  return typeof match?.referenceAnswer === 'string' ? match.referenceAnswer : null;
};
