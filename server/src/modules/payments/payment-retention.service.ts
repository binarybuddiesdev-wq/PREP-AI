import { Injectable } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { WorkerCron } from '@/common/jobs/worker-cron.decorator.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { getPaymentChargeRetentionCutoff } from './payment-retention.js';

@Injectable()
export class PaymentRetentionService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    @InjectPinoLogger(PaymentRetentionService.name) private readonly logger: PinoLogger
  ) {}

  @WorkerCron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredPaymentCharges(): Promise<void> {
    if (!this.postgres.workerClient_) return;
    try {
      const result = await this.postgres.deleteExpiredPaymentLedger(
        getPaymentChargeRetentionCutoff(new Date())
      );
      this.logger.info(
        { deletedCharges: result.deleted_charges, deletedRefunds: result.deleted_refunds },
        'Expired payment charge and refund records removed'
      );
    } catch (error) {
      this.logger.warn({ err: error }, 'Expired payment charge cleanup failed');
    }
  }
}
