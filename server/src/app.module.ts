import { LoggerModule } from 'nestjs-pino';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import { appConfig } from './config/app.config.js';
import { loggerConfig, validateEnv } from './config/index.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { TechExpertModule } from './modules/tech-expert/tech-expert.module.js';
import { UserModule } from './modules/user/user.module.js';
import { TopicModule } from './modules/topic/topic.module.js';
import { QuestionModule } from './modules/question/question.module.js';
import { TheoryModule } from './modules/theory/theory.module.js';
import { CodingModule } from './modules/coding/coding.module.js';
import { PdfModule } from './modules/pdf/pdf.module.js';
import { RedisModule } from './common/redis/redis.module.js';
import { MetricsModule } from './modules/metrics/metrics.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { StudyChatModule } from './modules/study-chat/study-chat.module.js';
import { TracingModule } from './telemetry/tracing.module.js';
import { MongoIdempotencyCleanupScheduler } from './common/idempotency/mongo-idempotency-cleanup.scheduler.js';
import { PrismaService } from './prisma/prisma.service.js';
import { ClerkAuthGuard } from './common/guards/clerk-auth.guard.js';
import { PaymentsModule } from './modules/payments/payments.module.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      validate: validateEnv,
      envFilePath: join(__dirname, '..', '..', '.env'),
    }),
    ScheduleModule.forRoot(),
    LoggerModule.forRoot(loggerConfig),
    RedisModule,
    PrismaModule,
    HealthModule,
    MetricsModule,
    TechExpertModule,
    UserModule,
    TopicModule,
    QuestionModule,
    TheoryModule,
    CodingModule,
    PdfModule,
    NotificationsModule,
    StudyChatModule,
    PaymentsModule,
    TracingModule,
  ],
  controllers: [],
  providers: [
    // Routes are closed by default; @Public() is the only way to open one.
    { provide: APP_GUARD, useClass: ClerkAuthGuard },
    {
      provide: MongoIdempotencyCleanupScheduler,
      useFactory: (prisma: PrismaService) => new MongoIdempotencyCleanupScheduler(prisma),
      inject: [PrismaService],
    },
  ],
})
export class AppModule {}
