const LOCAL_TEST_SUFFIX = ':local-test';

const localTestSuffix = (localTestMode: boolean): string =>
  localTestMode ? LOCAL_TEST_SUFFIX : '';

export const theorySessionQuotaKey = (userId: string, utcDay: string, localTestMode: boolean) =>
  `quota:${userId}:${utcDay}:theory_sessions${localTestSuffix(localTestMode)}`;

export const pdfUploadQuotaKey = (userId: string, utcDay: string) =>
  `quota:${userId}:${utcDay}:pdf_uploads`;

export const aiTokenQuotaKey = (userId: string, utcDay: string) =>
  `quota:${userId}:${utcDay}:ai_tokens`;

export const codingSolvedQuotaKey = (userId: string, utcDay: string, localTestMode: boolean) =>
  `coding-solved:${userId}:${utcDay}${localTestSuffix(localTestMode)}`;

export const codingSolvedItemKey = (userId: string, problemId: string, localTestMode: boolean) =>
  `coding-problem:${userId}:${problemId}${localTestSuffix(localTestMode)}`;

export const codingReviewQuotaKey = (userId: string, utcDay: string, localTestMode: boolean) =>
  `coding-reviews:${userId}:${utcDay}${localTestSuffix(localTestMode)}`;
