import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { WorkerCron } from '@/common/jobs/worker-cron.decorator.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { getErrorName } from '@/common/utils/error-name.js';

@Injectable()
export class AuditLogRetentionScheduler {
  private readonly logger = new Logger(AuditLogRetentionScheduler.name);

  constructor(private readonly postgres: PrismaPostgresqlService) {}

  @WorkerCron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanup(): Promise<void> {
    const client = this.postgres.client_;
    if (!client) return;

    try {
      const result = await client.$queryRaw<Array<{ deleted_count: bigint }>>`
        SELECT public.prepai_prune_audit_log() AS deleted_count
      `;
      this.logger.log(
        { deletedCount: Number(result[0]?.deleted_count ?? 0) },
        'Audit log retention completed'
      );
    } catch (error) {
      this.logger.warn({ err: getErrorName(error) }, 'Audit log retention failed');
    }
  }
}
