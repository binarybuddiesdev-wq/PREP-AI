import { ERROR_CODES, type ICodingReviewRequestError } from '@/core';
import { getApiErrorCode, getApiErrorMessage } from '@/utils';

export const getCodingReviewRequestError = (error: unknown): ICodingReviewRequestError => {
  if (getApiErrorCode(error) === ERROR_CODES.DAILY_REVIEW_LIMIT) {
    return {
      message: 'You have reached your daily AI review limit. It resets at 00:00 UTC.',
      canRetry: false,
    };
  }

  return {
    message: getApiErrorMessage(error, 'send the AI review request'),
    canRetry: true,
  };
};
