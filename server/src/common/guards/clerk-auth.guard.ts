import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createClerkClient } from '@clerk/clerk-sdk-node';
import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorator.js';
import { ACCOUNT_DELETED, USER_DATABASE_UNAVAILABLE } from '@/common/constants/api.constants.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { deletedUserKey } from '@/common/utils/deleted-user.js';
import { PrismaService } from '@/prisma/prisma.service.js';
import { MetricsService } from '@/modules/metrics/metrics.service.js';
import { isLocalTestModeRequested } from '@/common/utils/local-test-mode.js';
import { parseCommaSeparatedList } from '@/common/utils/comma-separated-list.js';

const USER_LOOKUP_TIMEOUT_MS = 4_000;
const DELETED_MARKER_TIMEOUT_MS = 500;
const BEARER_AUTHORIZATION_PATTERN = /^Bearer\s+(\S+)$/i;

type ClerkClient = ReturnType<typeof createClerkClient>;

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  private clerkClient?: ClerkClient;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly metrics: MetricsService,
    private readonly redis: RedisService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    // Controllers that list this guard run it again after the global one.
    if (request.user) {
      return true;
    }

    const authorization = request.headers.authorization;
    if (!authorization) {
      this.metrics.recordClerkAuthFailure('missing_header');
      throw new UnauthorizedException('Missing authorization header');
    }

    const token = BEARER_AUTHORIZATION_PATTERN.exec(authorization)?.[1];
    if (!token) {
      this.metrics.recordClerkAuthFailure('invalid_header');
      throw new UnauthorizedException('Invalid authorization header format');
    }

    const client = this.getClerkClient();
    const authorizedParties = this.getAuthorizedParties();
    let payload;

    try {
      payload = await client.verifyToken(
        token,
        authorizedParties.length > 0 ? { authorizedParties } : undefined
      );
    } catch {
      this.metrics.recordClerkAuthFailure('invalid_token');
      throw new UnauthorizedException('Invalid session token');
    }

    const clerkUserId = payload.sub;
    let lookupTimeout: ReturnType<typeof setTimeout> | undefined;
    const userLookup = this.prisma.user.findUnique({ where: { clerkUserId } });
    const user = await Promise.race([
      userLookup,
      new Promise<never>((_, reject) => {
        lookupTimeout = setTimeout(
          () => reject(new UserLookupTimeoutError()),
          USER_LOOKUP_TIMEOUT_MS
        );
      }),
    ])
      .catch((error: unknown) => {
        if (error instanceof UserLookupTimeoutError || isMongoServerUnavailable(error)) {
          throw new ServiceUnavailableException(USER_DATABASE_UNAVAILABLE, {
            cause: error,
          });
        }
        throw error;
      })
      .finally(() => {
        if (lookupTimeout) clearTimeout(lookupTimeout);
      });

    // Only someone without a profile can be a deleted account.
    if (!user && (await this.wasDeleted(clerkUserId))) {
      throw new UnauthorizedException(ACCOUNT_DELETED);
    }

    request.user = {
      id: clerkUserId,
      email: user?.email ?? readTokenEmail(payload),
      role: user?.role ?? 'USER',
      localTestMode: isLocalTestModeRequested(this.config, request.headers['x-prepai-test-mode']),
    };
    return true;
  }

  // Fails open: a Redis outage must not sign every new user out.
  private async wasDeleted(clerkUserId: string): Promise<boolean> {
    try {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const marker = await Promise.race([
        this.redis.getCacheValue(deletedUserKey(clerkUserId)),
        new Promise<null>((resolve) => {
          timeout = setTimeout(() => resolve(null), DELETED_MARKER_TIMEOUT_MS);
        }),
      ]).finally(() => clearTimeout(timeout));
      return marker !== null;
    } catch {
      return false;
    }
  }

  private getClerkClient(): ClerkClient {
    if (this.clerkClient) return this.clerkClient;

    const secretKey = this.config.get<string>('CLERK_SECRET_KEY');
    if (!secretKey) {
      throw new ServiceUnavailableException('Authentication is not configured on this server');
    }
    this.clerkClient = createClerkClient({ secretKey });
    return this.clerkClient;
  }

  private getAuthorizedParties(): string[] {
    return parseCommaSeparatedList(this.config.get<string>('CLERK_AUTHORIZED_PARTIES'));
  }
}

class UserLookupTimeoutError extends Error {
  constructor() {
    super(`User profile lookup exceeded ${USER_LOOKUP_TIMEOUT_MS}ms`);
    this.name = 'UserLookupTimeoutError';
  }
}

const readTokenEmail = (payload: object): string => {
  const email = (payload as { email?: unknown }).email;
  return typeof email === 'string' ? email : '';
};

const isMongoServerUnavailable = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;

  const databaseError = error as { code?: unknown; meta?: { message?: unknown } };
  if (databaseError.code === 'P1001' || databaseError.code === 'P1002') return true;
  return (
    databaseError.code === 'P2010' &&
    typeof databaseError.meta?.message === 'string' &&
    /server selection timeout|no available servers/i.test(databaseError.meta.message)
  );
};
