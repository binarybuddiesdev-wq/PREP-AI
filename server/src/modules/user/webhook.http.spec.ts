import { ConfigService } from '@nestjs/config';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Webhook } from 'svix';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerGlobalMiddleware } from '@/config/middleware.config.js';
import { AuditLogService } from '@/modules/audit/audit-log.service.js';

import { MetricsService } from '../metrics/metrics.service.js';
import { UserService } from './user.service.js';
import { WebhookController } from './webhook.controller.js';

const SECRET = `whsec_${Buffer.from('webhook-http-spec-secret').toString('base64')}`;
const BODY_LIMIT_BYTES = 4096;

const clerkUser = {
  id: 'user_2abc',
  object: 'user',
  first_name: 'Ada',
  last_name: null,
  image_url: 'https://img.clerk.com/ada.png',
  primary_email_address_id: 'idn_primary',
  email_addresses: [
    { id: 'idn_old', object: 'email_address', email_address: 'old@example.com' },
    { id: 'idn_primary', object: 'email_address', email_address: 'ada@example.com' },
  ],
  created_at: 1_700_000_000_000,
};

const event = (type: string, data: unknown) => ({
  type,
  data,
  object: 'event',
  timestamp: 1_700_000_000_000,
  instance_id: 'ins_1',
});

describe('Clerk webhook over HTTP', () => {
  let app: NestFastifyApplication;
  const userService = { createUser: vi.fn(), updateUser: vi.fn(), deleteUser: vi.fn() };

  const send = (payload: string, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: '/webhooks/clerk',
      headers: { 'content-type': 'application/json', ...headers },
      payload,
    });

  const sendSigned = (body: unknown) => {
    const payload = JSON.stringify(body);
    const messageId = 'msg_1';
    const sentAt = new Date();
    return send(payload, {
      'svix-id': messageId,
      'svix-timestamp': String(Math.floor(sentAt.getTime() / 1000)),
      'svix-signature': new Webhook(SECRET).sign(messageId, sentAt, payload),
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [WebhookController],
      providers: [
        { provide: UserService, useValue: userService },
        { provide: ConfigService, useValue: { get: () => SECRET } },
        { provide: MetricsService, useValue: { recordWebhookSignatureFailure: vi.fn() } },
        { provide: AuditLogService, useValue: { recordSecurityFailure: vi.fn() } },
        {
          provide: 'PinoLogger:WebhookController',
          useValue: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: BODY_LIMIT_BYTES }),
      { rawBody: true, logger: false }
    );
    registerGlobalMiddleware(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    userService.createUser.mockReset().mockResolvedValue({ id: 'db_1' });
    userService.updateUser.mockReset().mockResolvedValue({ id: 'db_1' });
    userService.deleteUser.mockReset().mockResolvedValue({ id: 'db_1' });
  });

  it('should create a user from a full Clerk payload', async () => {
    const response = await sendSigned(event('user.created', clerkUser));

    expect(response.statusCode).toBe(200);
    expect(userService.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user_2abc', primary_email_address_id: 'idn_primary' })
    );
  });

  it('should update a user with the primary email, not the first one', async () => {
    const response = await sendSigned(event('user.updated', clerkUser));

    expect(response.statusCode).toBe(200);
    expect(userService.updateUser).toHaveBeenCalledWith('user_2abc', {
      email: 'ada@example.com',
      name: 'Ada',
      avatarUrl: 'https://img.clerk.com/ada.png',
    });
  });

  it('should delete a user from the id-only payload Clerk sends', async () => {
    const response = await sendSigned(
      event('user.deleted', { id: 'user_2abc', object: 'user', deleted: true })
    );

    expect(response.statusCode).toBe(200);
    expect(userService.deleteUser).toHaveBeenCalledWith('user_2abc', 'msg_1');
  });

  it('should acknowledge an event type it does not handle', async () => {
    const response = await sendSigned(event('session.created', { id: 'sess_1' }));

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({ received: true, skipped: true });
  });

  it('should reject a handled event with a malformed payload', async () => {
    const response = await sendSigned(event('user.created', { object: 'user' }));

    expect(response.statusCode).toBe(400);
    expect(userService.createUser).not.toHaveBeenCalled();
  });

  it('should answer 400, not 500, for malformed JSON', async () => {
    const response = await send('{"type":');

    expect(response.statusCode).toBe(400);
  });

  it('should answer 413, not 500, for an oversized body', async () => {
    const response = await send(JSON.stringify({ padding: 'x'.repeat(BODY_LIMIT_BYTES) }));

    expect(response.statusCode).toBe(413);
  });
});
