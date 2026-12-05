import { RazorpayApiError } from './razorpay-provider.js';

export function epochDate(value: number | null | undefined): Date | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(value * 1000)
    : null;
}

export function redactProviderError(error: unknown): Record<string, unknown> {
  if (error instanceof RazorpayApiError) {
    return { name: error.name, statusCode: error.statusCode, code: error.code };
  }
  if (error instanceof Error) return { name: error.name };
  return { name: 'UnknownError' };
}
