import { FastifyReply, FastifyRequest } from 'fastify';
import { ExceptionFilter, Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { SentryExceptionCaptured } from '@sentry/nestjs';

// Only Fastify's own codes: third-party SDK errors also carry a statusCode that is not ours.
const isFastifyClientError = (exception: unknown): exception is Error & { statusCode: number } => {
  if (!(exception instanceof Error)) return false;
  const { code, statusCode } = exception as Error & { code?: unknown; statusCode?: unknown };
  return (
    typeof code === 'string' &&
    code.startsWith('FST_') &&
    typeof statusCode === 'number' &&
    statusCode >= 400 &&
    statusCode < 500
  );
};

const extractCode = (exceptionResponse: unknown): string | undefined => {
  if (typeof exceptionResponse !== 'object' || exceptionResponse === null) return undefined;
  const { code } = exceptionResponse as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  @SentryExceptionCaptured()
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let code: string | undefined;

    if (
      typeof exception === 'object' &&
      exception !== null &&
      'statusCode' in exception &&
      (exception as Record<string, unknown>).statusCode === 429
    ) {
      status = HttpStatus.TOO_MANY_REQUESTS;
      message = 'Too many requests, please slow down';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      message = this.extractMessage(exception, exceptionResponse);
      code = extractCode(exceptionResponse);
    } else if (isFastifyClientError(exception)) {
      status = exception.statusCode;
      message = exception.message;
    }

    if (status >= 500) {
      const cause = exception instanceof Error ? exception.cause : undefined;
      const errorMessage =
        exception instanceof Error
          ? `${exception.message}\n${exception.stack}${cause instanceof Error ? `\nCause: ${cause.message}` : ''}`
          : JSON.stringify(exception);
      this.logger.error(
        `HTTP ${status} Error: ${errorMessage}`,
        `${request.method} ${request.url}`
      );
    } else {
      this.logger.warn(`HTTP ${status} Warning: ${message}`, `${request.method} ${request.url}`);
    }

    void reply.status(status).send({
      success: false,
      message,
      statusCode: status,
      ...(code ? { code } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  private extractMessage(exception: unknown, exceptionResponse: unknown): string {
    if (!exceptionResponse) {
      return 'Internal server error';
    }

    if (
      typeof exceptionResponse === 'object' &&
      exceptionResponse !== null &&
      'message' in exceptionResponse
    ) {
      const message = (exceptionResponse as { message: unknown }).message;
      if (Array.isArray(message)) {
        return message.join(', ');
      }
      if (typeof message === 'string') {
        return message;
      }
    }

    if (exception instanceof HttpException) {
      return exception.message;
    }

    return 'Internal server error';
  }
}
