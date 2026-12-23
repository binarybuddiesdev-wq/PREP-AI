import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  BadRequestException,
  InternalServerErrorException,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Webhook } from 'svix';
import type { ZodType } from 'zod';
import { Public } from '@/common/decorators/public.decorator.js';
import { UserService } from './user.service.js';
import {
  clerkWebhookEnvelopeSchema,
  clerkWebhookEventSchema,
  primaryEmailOf,
} from './dto/index.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { AuditLogService } from '@/modules/audit/audit-log.service.js';
import { INVALID_WEBHOOK_PAYLOAD } from '@/common/constants/api.constants.js';

const HANDLED_TYPES = new Set(['user.created', 'user.updated', 'user.deleted']);

@Controller('webhooks')
export class WebhookController {
  constructor(
    private readonly userService: UserService,
    private readonly config: ConfigService,
    private readonly metrics: MetricsService,
    private readonly auditLog: AuditLogService,
    @InjectPinoLogger(WebhookController.name) private readonly logger: PinoLogger
  ) {}

  @Public()
  @Post('clerk')
  @HttpCode(HttpStatus.OK)
  async handleClerkWebhook(
    @Body() body: unknown,
    @Headers('svix-id') svixId: string,
    @Headers('svix-timestamp') svixTimestamp: string,
    @Headers('svix-signature') svixSignature: string,
    @Req() request: RawBodyRequest<FastifyRequest>
  ) {
    const secret = this.config.get<string>('CLERK_WEBHOOK_SECRET');
    if (!secret) {
      this.logger.error('CLERK_WEBHOOK_SECRET not configured');
      throw new InternalServerErrorException('Webhook processing is not configured on this server');
    }

    if (!svixId || !svixTimestamp || !svixSignature) {
      this.metrics.recordWebhookSignatureFailure('clerk');
      await this.auditLog.recordSecurityFailure('CLERK', 'webhooks/clerk');
      this.logger.warn('Missing svix headers');
      throw new BadRequestException('Missing webhook headers');
    }

    if (!request.rawBody) {
      throw new InternalServerErrorException('Raw webhook body unavailable');
    }

    const wh = new Webhook(secret);

    try {
      wh.verify(request.rawBody, {
        'svix-id': svixId,
        'svix-timestamp': svixTimestamp,
        'svix-signature': svixSignature,
      });
    } catch (err) {
      this.metrics.recordWebhookSignatureFailure('clerk');
      await this.auditLog.recordSecurityFailure('CLERK', 'webhooks/clerk');
      this.logger.warn({ err }, 'Webhook signature verification failed');
      throw new BadRequestException('Invalid webhook signature');
    }

    const envelope = this.parsePayload(clerkWebhookEnvelopeSchema, body);
    if (!HANDLED_TYPES.has(envelope.type)) {
      this.logger.warn({ type: envelope.type }, 'Unhandled webhook event type');
      return { received: true, skipped: true };
    }

    const event = this.parsePayload(clerkWebhookEventSchema, body);
    this.logger.info({ type: event.type, clerkUserId: event.data.id }, 'Processing Clerk webhook');

    switch (event.type) {
      case 'user.created': {
        const user = await this.userService.createUser(event.data);
        // Null when a late delivery for a deleted account was ignored.
        if (user) this.logger.info({ userId: user.id }, 'User created via webhook');
        return { received: true, userId: user?.id };
      }
      case 'user.updated': {
        const { data } = event;
        const user = await this.userService.updateUser(data.id, {
          email: primaryEmailOf(data),
          name: `${data.first_name ?? ''} ${data.last_name ?? ''}`.trim(),
          avatarUrl: data.image_url ?? undefined,
        });
        this.logger.info({ userId: user?.id }, 'User updated via webhook');
        return { received: true, userId: user?.id };
      }
      case 'user.deleted': {
        const user = await this.userService.deleteUser(event.data.id, svixId);
        this.logger.info({ userId: user?.id }, 'User deleted via webhook');
        return { received: true };
      }
    }
  }

  private parsePayload<T>(schema: ZodType<T>, body: unknown): T {
    const result = schema.safeParse(body);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
      this.logger.warn({ fields }, 'Clerk webhook payload failed validation');
      throw new BadRequestException(INVALID_WEBHOOK_PAYLOAD);
    }
    return result.data;
  }
}
