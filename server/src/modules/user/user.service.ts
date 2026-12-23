import { Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaPostgresqlService, PrismaService } from '@/prisma/prisma.service.js';
import { currentSubscriptionWhere } from '@/common/utils/payment-subscription-filters.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createClerkClient } from '@clerk/clerk-sdk-node';

import { primaryEmailOf, type ClerkUserData } from './dto/index.js';
import { AuditLogService } from '@/modules/audit/audit-log.service.js';
import {
  ACCOUNT_DELETED,
  ACCOUNT_EMAIL_IN_USE,
  USER_SYNC_UNAVAILABLE,
} from '@/common/constants/api.constants.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { DELETED_USER_TTL_SECONDS, deletedUserKey } from '@/common/utils/deleted-user.js';

const MAX_CREATE_ATTEMPTS = 3;

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectPinoLogger(UserService.name) private readonly logger: PinoLogger,
    private readonly auditLog: AuditLogService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly redis: RedisService
  ) {}

  async createUser(dto: ClerkUserData) {
    const { id, first_name, last_name, image_url } = dto;
    const email = primaryEmailOf(dto);

    if (!email) {
      throw new BadRequestException('User must have at least one email address');
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { clerkUserId: id },
    });

    if (existingUser) {
      this.logger.info({ userId: existingUser.id }, 'User already exists, returning existing');
      return existingUser;
    }

    if (await this.wasDeleted(id)) {
      this.logger.warn({ clerkUserId: id }, 'Ignoring a late creation of a deleted account');
      return null;
    }

    const user = await this.insertUser({
      clerkUserId: id,
      email,
      name: `${first_name ?? ''} ${last_name ?? ''}`.trim(),
      avatarUrl: image_url ?? undefined,
    });

    this.logger.info({ userId: user.id }, 'User registered successfully');
    return user;
  }

  async findByClerkId(clerkUserId: string) {
    return this.prisma.user.findUnique({
      where: { clerkUserId },
    });
  }

  private async insertUser(profile: {
    clerkUserId: string;
    email: string;
    name: string;
    avatarUrl?: string | null;
  }) {
    const data = { ...profile, role: 'USER' as const, isNewUser: true };
    // A concurrent request can create this user, or erase the stale one, between any two steps.
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.prisma.user.create({ data });
      } catch (error: unknown) {
        if (!this.isPrismaError(error, 'P2002')) throw error;
        const winner = await this.prisma.user.findUnique({
          where: { clerkUserId: profile.clerkUserId },
        });
        if (winner) return winner;
        if (attempt === MAX_CREATE_ATTEMPTS) throw error;
        await this.releaseEmail(profile.email, profile.clerkUserId);
      }
    }
  }

  // A missed user.deleted webhook leaves the old row holding the email. Accounts are never
  // merged: the old one is erased, and only once Clerk confirms it no longer exists.
  private async releaseEmail(email: string, claimantClerkUserId: string) {
    const holder = await this.prisma.user.findUnique({ where: { email } });
    if (!holder || holder.clerkUserId === claimantClerkUserId) return;

    const secretKey = this.config.get<string>('CLERK_SECRET_KEY');
    if (!secretKey) {
      throw new ConflictException(ACCOUNT_EMAIL_IN_USE);
    }
    try {
      await createClerkClient({ secretKey }).users.getUser(holder.clerkUserId);
    } catch (error: unknown) {
      if ((error as { status?: number }).status !== 404) throw error;
      await this.eraseStaleAccount(holder.clerkUserId);
      return;
    }
    throw new ConflictException(ACCOUNT_EMAIL_IN_USE);
  }

  private async eraseStaleAccount(clerkUserId: string) {
    // Erasing would leave a live subscription charging with no account to cancel it from.
    if (await this.hasCurrentSubscription(clerkUserId)) {
      this.logger.error(
        { clerkUserId },
        'Stale account has a subscription; cancel it and erase the account manually'
      );
      throw new ConflictException(ACCOUNT_EMAIL_IN_USE);
    }
    try {
      await this.deleteUser(clerkUserId);
    } catch (error: unknown) {
      // P2025: a concurrent request erased it first.
      if (!this.isPrismaError(error, 'P2025')) throw error;
    }
  }

  private async hasCurrentSubscription(clerkUserId: string) {
    if (!this.config.get<string>('POSTGRESQL_URL')) return false;
    const count = await this.postgres.withTenantContext(clerkUserId, (tx) =>
      tx.paymentSubscription.count({
        where: {
          ...currentSubscriptionWhere(clerkUserId),
          // A checkout the provider never confirmed cannot charge anyone.
          NOT: { status: 'creating', razorpaySubscriptionId: null },
        },
      })
    );
    return count > 0;
  }

  private isPrismaError(error: unknown, code: 'P2002' | 'P2025') {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
  }

  async findOrCreateUser(clerkUserId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (existing) {
      return existing;
    }

    this.logger.info({ clerkUserId }, 'User not found in DB, fetching from Clerk');

    const secretKey = this.config.get<string>('CLERK_SECRET_KEY');
    if (!secretKey) {
      throw new ServiceUnavailableException(
        'User synchronization is not configured on this server'
      );
    }
    const client = createClerkClient({ secretKey });
    const clerkUser = await client.users.getUser(clerkUserId).catch((error: unknown) => {
      if ((error as { status?: number }).status === 404) {
        throw new UnauthorizedException(ACCOUNT_DELETED);
      }
      throw new ServiceUnavailableException(USER_SYNC_UNAVAILABLE, { cause: error });
    });

    const primaryEmail =
      clerkUser.emailAddresses?.find((e) => e.id === clerkUser.primaryEmailAddressId)
        ?.emailAddress ??
      clerkUser.emailAddresses?.[0]?.emailAddress ??
      '';
    if (!primaryEmail) {
      throw new BadRequestException('User must have at least one email address');
    }

    const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ');
    const avatarUrl = clerkUser.imageUrl ?? null;

    const user = await this.insertUser({ clerkUserId, email: primaryEmail, name, avatarUrl });

    this.logger.info({ userId: user.id }, 'User created via lazy sync');
    return user;
  }

  async updateUser(
    clerkUserId: string,
    data: { email?: string; name?: string; avatarUrl?: string }
  ) {
    const user = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      this.logger.warn({ clerkUserId }, 'User not found for update');
      return null;
    }

    const update = () => this.prisma.user.update({ where: { clerkUserId }, data });
    let updated;
    try {
      updated = await update();
    } catch (error: unknown) {
      if (!data.email || !this.isPrismaError(error, 'P2002')) throw error;
      await this.releaseEmail(data.email, clerkUserId);
      updated = await update();
    }

    this.logger.info({ userId: updated.id }, 'User updated');
    return updated;
  }

  private async markDeleted(clerkUserId: string) {
    try {
      await this.redis.setCacheValue(deletedUserKey(clerkUserId), '1', DELETED_USER_TTL_SECONDS);
    } catch (error) {
      this.logger.warn({ err: error }, 'Could not mark the deleted account');
    }
  }

  // Fails open: the marker only guards against a late redelivery.
  private async wasDeleted(clerkUserId: string) {
    try {
      return (await this.redis.getCacheValue(deletedUserKey(clerkUserId))) !== null;
    } catch {
      return false;
    }
  }

  async deleteUser(clerkUserId: string, webhookEventId?: string) {
    // First, so a retry still writes it after the profile has gone.
    await this.markDeleted(clerkUserId);

    const user = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      this.logger.warn({ clerkUserId }, 'User not found for deletion');
      return null;
    }

    await this.auditLog.append({
      actorType: 'PROVIDER',
      actorId: 'clerk',
      subjectUserId: clerkUserId,
      action: 'user.account_deleted',
      resourceType: 'user',
      resourceId: clerkUserId,
      eventKey: `clerk-user-deleted:${webhookEventId ?? clerkUserId}`,
    });

    await this.prisma.userSettings.deleteMany({
      where: { userId: user.id },
    });
    await this.prisma.inAppNotification.deleteMany({
      where: { userId: user.id },
    });
    await this.prisma.studyChatConversation.deleteMany({
      where: { userId: user.id },
    });
    await this.prisma.studyChatOperation.deleteMany({
      where: { userId: user.id },
    });

    await this.prisma.user.delete({
      where: { clerkUserId },
    });

    this.logger.info({ userId: user.id }, 'User deleted');
    return user;
  }

  async markSetupComplete(clerkUserId: string) {
    const user = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      this.logger.warn({ clerkUserId }, 'User not found for setup completion');
      return null;
    }

    const updated = await this.prisma.user.update({
      where: { clerkUserId },
      data: { isNewUser: false },
    });

    this.logger.info({ userId: updated.id }, 'Setup marked complete');
    return updated;
  }

  async getSettings(clerkUserId: string) {
    const user = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      this.logger.warn({ clerkUserId }, 'User not found for settings');
      return null;
    }

    const settings = await this.prisma.userSettings.findUnique({
      where: { userId: user.id },
    });

    return settings ? this.withReminderDefaults(settings) : null;
  }

  async upsertSettings(
    clerkUserId: string,
    data: {
      profile?: Record<string, unknown>;
      preferences?: Record<string, unknown>;
      notifications?: Record<string, unknown>;
    }
  ) {
    const user = await this.prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      this.logger.warn({ clerkUserId }, 'User not found for settings upsert');
      return null;
    }

    const createData: Prisma.UserSettingsUncheckedCreateInput = {
      userId: user.id,
    };
    if (data.profile !== undefined) createData.profile = data.profile as Prisma.InputJsonValue;
    if (data.preferences !== undefined)
      createData.preferences = data.preferences as Prisma.InputJsonValue;
    if (data.notifications !== undefined)
      createData.notifications = data.notifications as Prisma.InputJsonValue;
    const reminderPreferences = data.notifications;
    if (reminderPreferences) {
      if ('dailyReminder' in reminderPreferences || 'email' in reminderPreferences) {
        createData.dailyReminderEnabled =
          reminderPreferences.email !== false && reminderPreferences.dailyReminder === true;
      }
      if (typeof reminderPreferences.dailyReminderTime === 'string') {
        createData.dailyReminderTime = reminderPreferences.dailyReminderTime;
      }
      if (typeof reminderPreferences.timezone === 'string') {
        createData.timezone = reminderPreferences.timezone;
      }
    }

    const updateData: Prisma.UserSettingsUncheckedUpdateInput = {};
    if (data.profile !== undefined) updateData.profile = data.profile as Prisma.InputJsonValue;
    if (data.preferences !== undefined)
      updateData.preferences = data.preferences as Prisma.InputJsonValue;
    if (data.notifications !== undefined)
      updateData.notifications = data.notifications as Prisma.InputJsonValue;
    if (reminderPreferences) {
      if ('dailyReminder' in reminderPreferences || 'email' in reminderPreferences) {
        updateData.dailyReminderEnabled =
          reminderPreferences.email !== false && reminderPreferences.dailyReminder === true;
      }
      if (typeof reminderPreferences.dailyReminderTime === 'string') {
        updateData.dailyReminderTime = reminderPreferences.dailyReminderTime;
      }
      if (typeof reminderPreferences.timezone === 'string') {
        updateData.timezone = reminderPreferences.timezone;
      }
    }

    const settings = await this.prisma.userSettings.upsert({
      where: { userId: user.id },
      create: createData,
      update: updateData,
    });

    this.logger.info({ userId: user.id }, 'Settings upserted');
    return this.withReminderDefaults(settings);
  }

  private withReminderDefaults<
    T extends {
      dailyReminderEnabled: boolean | null;
      dailyReminderTime: string | null;
      timezone: string | null;
    },
  >(settings: T) {
    return {
      ...settings,
      dailyReminderEnabled: settings.dailyReminderEnabled ?? false,
      dailyReminderTime: settings.dailyReminderTime ?? '19:00',
      timezone: settings.timezone ?? 'UTC',
    };
  }
}
