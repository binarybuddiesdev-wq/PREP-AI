import { Injectable } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { WorkerCron } from '@/common/jobs/worker-cron.decorator.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { NotificationsService } from './notifications.service.js';

@Injectable()
export class EmailReminderScheduler {
  constructor(
    private readonly notifications: NotificationsService,
    @InjectPinoLogger(EmailReminderScheduler.name) private readonly logger: PinoLogger
  ) {}

  @WorkerCron(CronExpression.EVERY_MINUTE)
  async scheduleDueReminders(): Promise<void> {
    try {
      await this.notifications.enqueueDueDailyReminders();
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to scan daily email reminders');
    }
  }

  @WorkerCron(CronExpression.EVERY_DAY_AT_2AM)
  async cleanupExpiredNotifications(): Promise<void> {
    try {
      await this.notifications.cleanupExpiredInAppNotifications();
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to clean up expired in-app notifications');
    }
  }
}
