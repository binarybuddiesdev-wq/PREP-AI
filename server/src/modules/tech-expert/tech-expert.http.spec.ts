import { type CanActivate, type ExecutionContext } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { registerGlobalMiddleware } from '@/config/middleware.config.js';

import { TechExpertController } from './tech-expert.controller.js';
import { TechExpertService } from './tech-expert.service.js';

const signedIn: CanActivate = {
  canActivate: (context: ExecutionContext) => {
    context.switchToHttp().getRequest().user = { id: 'user_1' };
    return true;
  },
};

describe('Tech Expert over HTTP', () => {
  let app: NestFastifyApplication;
  const service = {
    askQuestion: vi.fn().mockResolvedValue({ data: null, error: null, meta: {} }),
    streamQuestion: vi.fn(async function* () {
      yield 'REST is';
    }),
  };

  const ask = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TechExpertController],
      providers: [{ provide: TechExpertService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    registerGlobalMiddleware(app);
    app.useGlobalGuards(signedIn);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => app.close());

  it.each(['/tech-expert', '/tech-expert/stream'])(
    'should accept a signed-in question on %s',
    async (url) => {
      const response = await ask(url, { question: 'What is REST?' });

      expect(response.statusCode).toBe(200);
    }
  );

  it.each(['/tech-expert', '/tech-expert/stream'])(
    'should still reject an empty question on %s',
    async (url) => {
      expect((await ask(url, { question: '' })).statusCode).toBe(400);
    }
  );
});
