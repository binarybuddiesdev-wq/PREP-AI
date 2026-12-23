import { RedisService } from '@/common/redis/redis.service.js';
import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from './user.service.js';
import { PrismaPostgresqlService, PrismaService } from '@/prisma/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import { AuditLogService } from '@/modules/audit/audit-log.service.js';
const mockGetClerkUser = vi.hoisted(() => vi.fn());

vi.mock('@clerk/clerk-sdk-node', () => ({
  createClerkClient: () => ({ users: { getUser: mockGetClerkUser } }),
}));

describe('UserService', () => {
  let service: UserService;
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    userSettings: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    inAppNotification: { deleteMany: ReturnType<typeof vi.fn> };
    studyChatConversation: { deleteMany: ReturnType<typeof vi.fn> };
    studyChatOperation: { deleteMany: ReturnType<typeof vi.fn> };
  };
  const countSubscriptions = vi.fn();
  const redis = { setCacheValue: vi.fn(), getCacheValue: vi.fn() };
  let mockPinoLogger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };

  const mockUser = {
    id: 'user_001',
    clerkUserId: 'clerk_123',
    email: 'john@example.com',
    name: 'John Doe',
    avatarUrl: 'https://example.com/avatar.jpg',
    role: 'USER',
    isNewUser: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockClerkDto = {
    id: 'clerk_123',
    email_addresses: [{ email_address: 'john@example.com' }],
    first_name: 'John',
    last_name: 'Doe',
    image_url: 'https://example.com/avatar.jpg',
  };

  beforeEach(async () => {
    mockGetClerkUser.mockReset();
    redis.setCacheValue.mockReset();
    redis.getCacheValue.mockReset().mockResolvedValue(null);
    countSubscriptions.mockReset().mockResolvedValue(0);
    prisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      userSettings: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
        deleteMany: vi.fn(),
      },
      inAppNotification: { deleteMany: vi.fn() },
      studyChatConversation: { deleteMany: vi.fn() },
      studyChatOperation: { deleteMany: vi.fn() },
    };

    mockPinoLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        {
          provide: PrismaPostgresqlService,
          useValue: {
            withTenantContext: (_userId: string, operation: (tx: unknown) => unknown) =>
              operation({ paymentSubscription: { count: countSubscriptions } }),
          },
        },
        { provide: ConfigService, useValue: { get: vi.fn(() => 'sk_test_secret') } },
        { provide: AuditLogService, useValue: { append: vi.fn().mockResolvedValue(undefined) } },
        { provide: 'PinoLogger:UserService', useValue: mockPinoLogger },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  describe('createUser', () => {
    it('should create a new user successfully', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(mockUser);

      const result = await service.createUser(mockClerkDto);

      expect(result).toEqual(mockUser);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
      });
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: {
          clerkUserId: 'clerk_123',
          email: 'john@example.com',
          name: 'John Doe',
          avatarUrl: 'https://example.com/avatar.jpg',
          role: 'USER',
          isNewUser: true,
        },
      });
    });

    it('should return existing user if already exists', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.createUser(mockClerkDto);

      expect(result).toEqual(mockUser);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('should return the matching user when create loses a P2002 race', async () => {
      const winningUser = { ...mockUser, id: 'user_winner' };
      prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(winningUser);
      prisma.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        })
      );

      await expect(service.createUser(mockClerkDto)).resolves.toEqual(winningUser);
      expect(prisma.user.findUnique).toHaveBeenNthCalledWith(2, {
        where: { clerkUserId: 'clerk_123' },
      });
    });

    it('should rethrow a P2002 error when no matching user exists after the race', async () => {
      const duplicateError = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(duplicateError);

      await expect(service.createUser(mockClerkDto)).rejects.toBe(duplicateError);
    });

    it('should rethrow unrelated create errors without another lookup', async () => {
      const databaseError = new Error('database unavailable');
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(databaseError);

      await expect(service.createUser(mockClerkDto)).rejects.toBe(databaseError);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
    });

    it('should throw BadRequestException if no email addresses', async () => {
      const dtoNoEmail = { ...mockClerkDto, email_addresses: [] };

      await expect(service.createUser(dtoNoEmail)).rejects.toThrow(BadRequestException);
    });

    it('should handle missing first_name and last_name', async () => {
      const dtoNoName = {
        ...mockClerkDto,
        first_name: undefined,
        last_name: undefined,
      };
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({ ...mockUser, name: '' });

      await service.createUser(dtoNoName);

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: '' }),
      });
    });

    it('should handle missing image_url', async () => {
      const dtoNoAvatar = { ...mockClerkDto, image_url: undefined };
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({ ...mockUser, avatarUrl: null });

      await service.createUser(dtoNoAvatar);

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ avatarUrl: undefined }),
      });
    });

    it('should handle multiple email addresses and use the first one', async () => {
      const dtoMultiEmail = {
        ...mockClerkDto,
        email_addresses: [
          { email_address: 'primary@example.com' },
          { email_address: 'secondary@example.com' },
        ],
      };
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(mockUser);

      await service.createUser(dtoMultiEmail);

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ email: 'primary@example.com' }),
      });
    });
  });

  describe('a stale account holding the same email', () => {
    const duplicateEmail = () =>
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      });
    const staleUser = { ...mockUser, id: 'user_stale', clerkUserId: 'clerk_old' };

    beforeEach(() => {
      prisma.user.findUnique.mockImplementation(({ where }) =>
        Promise.resolve(
          where.email || where.clerkUserId === staleUser.clerkUserId ? staleUser : null
        )
      );
      prisma.user.create.mockRejectedValueOnce(duplicateEmail()).mockResolvedValue(mockUser);
    });

    it('should erase the stale account and create the new one when Clerk no longer has it', async () => {
      mockGetClerkUser.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));

      await expect(service.createUser(mockClerkDto)).resolves.toEqual(mockUser);

      expect(mockGetClerkUser).toHaveBeenCalledWith('clerk_old');
      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { clerkUserId: 'clerk_old' } });
      expect(prisma.user.create).toHaveBeenCalledTimes(2);
    });

    it('should refuse with a conflict while the other Clerk account still exists', async () => {
      mockGetClerkUser.mockResolvedValue({ id: 'clerk_old' });

      await expect(service.createUser(mockClerkDto)).rejects.toThrow(ConflictException);

      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('should delete nothing when Clerk cannot be reached', async () => {
      const outage = Object.assign(new Error('clerk down'), { status: 503 });
      mockGetClerkUser.mockRejectedValue(outage);

      await expect(service.createUser(mockClerkDto)).rejects.toBe(outage);

      expect(prisma.user.delete).not.toHaveBeenCalled();
    });
  });

  describe('a stale account that may still be billed or is reached twice', () => {
    const uniqueViolation = () =>
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      });
    const missingRecord = () =>
      new Prisma.PrismaClientKnownRequestError('missing', {
        code: 'P2025',
        clientVersion: 'test',
      });
    const staleRow = { ...mockUser, id: 'user_stale', clerkUserId: 'clerk_old' };
    let rows: (typeof mockUser)[];

    // Enforces the two unique keys, so concurrent calls collide as they would in MongoDB.
    beforeEach(() => {
      rows = [{ ...staleRow }];
      const find = (where: { clerkUserId?: string; email?: string }) =>
        rows.find((row) =>
          where.email ? row.email === where.email : row.clerkUserId === where.clerkUserId
        ) ?? null;
      prisma.user.findUnique.mockImplementation(async ({ where }) => find(where));
      prisma.user.create.mockImplementation(async ({ data }) => {
        if (find({ clerkUserId: data.clerkUserId }) || find({ email: data.email })) {
          throw uniqueViolation();
        }
        const row = { ...mockUser, ...data, id: `user_${data.clerkUserId}` };
        rows.push(row);
        return row;
      });
      prisma.user.update.mockImplementation(async ({ where, data }) => {
        const row = find(where)!;
        if (data.email && rows.some((other) => other !== row && other.email === data.email)) {
          throw uniqueViolation();
        }
        return Object.assign(row, data);
      });
      prisma.user.delete.mockImplementation(async ({ where }) => {
        const row = find(where);
        if (!row) throw missingRecord();
        rows.splice(rows.indexOf(row), 1);
        return row;
      });
      mockGetClerkUser.mockImplementation(async (clerkUserId: string) => {
        if (clerkUserId === 'clerk_old') throw Object.assign(new Error('gone'), { status: 404 });
        return {
          id: clerkUserId,
          emailAddresses: [{ id: 'email_1', emailAddress: mockUser.email }],
          primaryEmailAddressId: 'email_1',
        };
      });
    });

    it('should succeed for both when the webhook and the first request arrive together', async () => {
      const [fromWebhook, fromRequest] = await Promise.all([
        service.createUser(mockClerkDto),
        service.findOrCreateUser('clerk_123'),
      ]);

      expect(fromWebhook?.clerkUserId).toBe('clerk_123');
      expect(fromRequest.clerkUserId).toBe('clerk_123');
      expect(rows.map((row) => row.clerkUserId)).toEqual(['clerk_123']);
    });

    it('should free a stale email when another user changes to it', async () => {
      rows.push({ ...mockUser, clerkUserId: 'clerk_123', email: 'before@example.com' });

      await expect(
        service.updateUser('clerk_123', { email: mockUser.email })
      ).resolves.toMatchObject({ clerkUserId: 'clerk_123', email: mockUser.email });
    });

    it('should refuse to erase a stale account that still has a subscription', async () => {
      countSubscriptions.mockResolvedValue(1);

      await expect(service.createUser(mockClerkDto)).rejects.toThrow(ConflictException);

      expect(rows.map((row) => row.clerkUserId)).toEqual(['clerk_old']);
      expect(mockPinoLogger.error).toHaveBeenCalled();
    });
  });

  it('should reject a Clerk user that has no email address', async () => {
    mockGetClerkUser.mockResolvedValue({ id: 'clerk_123', emailAddresses: [] });
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.findOrCreateUser('clerk_123')).rejects.toThrow(BadRequestException);

    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('should keep the avatar Clerk returns during lazy sync', async () => {
    mockGetClerkUser.mockResolvedValue({
      id: 'clerk_123',
      emailAddresses: [{ id: 'email_1', emailAddress: 'john@example.com' }],
      primaryEmailAddressId: 'email_1',
      imageUrl: 'https://img.clerk.com/a.png',
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue(mockUser);

    await service.findOrCreateUser('clerk_123');

    expect(prisma.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ avatarUrl: 'https://img.clerk.com/a.png' }),
    });
  });

  describe('findOrCreateUser', () => {
    it('should return the matching user when lazy creation loses a P2002 race', async () => {
      const winningUser = { ...mockUser, id: 'user_winner' };
      mockGetClerkUser.mockResolvedValue({
        id: 'clerk_123',
        emailAddresses: [{ emailAddress: 'john@example.com' }],
        primaryEmailAddressId: 'email_1',
        firstName: 'John',
        lastName: 'Doe',
      });
      prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(winningUser);
      prisma.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('duplicate', {
          code: 'P2002',
          clientVersion: 'test',
        })
      );

      await expect(service.findOrCreateUser('clerk_123')).resolves.toEqual(winningUser);
      expect(prisma.user.findUnique).toHaveBeenNthCalledWith(2, {
        where: { clerkUserId: 'clerk_123' },
      });
    });

    it('should rethrow lazy creation errors when no matching Clerk user was created', async () => {
      const duplicateError = new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      });
      mockGetClerkUser.mockResolvedValue({
        id: 'clerk_123',
        emailAddresses: [{ emailAddress: 'john@example.com' }],
        primaryEmailAddressId: 'email_1',
        firstName: 'John',
        lastName: 'Doe',
      });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(duplicateError);

      await expect(service.findOrCreateUser('clerk_123')).rejects.toBe(duplicateError);
    });

    it('should rethrow unrelated lazy creation errors without another lookup', async () => {
      const databaseError = new Error('database unavailable');
      mockGetClerkUser.mockResolvedValue({
        id: 'clerk_123',
        emailAddresses: [{ emailAddress: 'john@example.com' }],
        primaryEmailAddressId: 'email_1',
        firstName: 'John',
        lastName: 'Doe',
      });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(databaseError);

      await expect(service.findOrCreateUser('clerk_123')).rejects.toBe(databaseError);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
    });
  });

  describe('findByClerkId', () => {
    it('should return user if found', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.findByClerkId('clerk_123');

      expect(result).toEqual(mockUser);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
      });
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.findByClerkId('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('updateUser', () => {
    it('should update user successfully', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockResolvedValue({ ...mockUser, name: 'Jane Doe' });

      const result = await service.updateUser('clerk_123', { name: 'Jane Doe' });

      expect(result?.name).toBe('Jane Doe');
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
        data: { name: 'Jane Doe' },
      });
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.updateUser('nonexistent', { name: 'Jane' });

      expect(result).toBeNull();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('should update multiple fields', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockResolvedValue(mockUser);

      await service.updateUser('clerk_123', {
        email: 'new@example.com',
        name: 'New Name',
        avatarUrl: 'https://new.com/avatar.jpg',
      });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
        data: {
          email: 'new@example.com',
          name: 'New Name',
          avatarUrl: 'https://new.com/avatar.jpg',
        },
      });
    });
  });

  describe('deleteUser', () => {
    it('should delete user and settings', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.deleteMany.mockResolvedValue({ count: 1 });
      prisma.user.delete.mockResolvedValue(mockUser);

      const result = await service.deleteUser('clerk_123');

      expect(result).toEqual(mockUser);
      expect(prisma.userSettings.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
      });
      expect(prisma.inAppNotification.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
      });
      expect(prisma.studyChatConversation.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
      });
      expect(prisma.studyChatOperation.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
      });
      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
      });
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.deleteUser('nonexistent');

      expect(result).toBeNull();
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });
  });

  describe('markSetupComplete', () => {
    it('should mark setup as complete', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockResolvedValue({ ...mockUser, isNewUser: false });

      const result = await service.markSetupComplete('clerk_123');

      expect(result?.isNewUser).toBe(false);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { clerkUserId: 'clerk_123' },
        data: { isNewUser: false },
      });
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.markSetupComplete('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('getSettings', () => {
    it('should return user settings', async () => {
      const mockSettings = {
        id: 'settings_001',
        userId: 'user_001',
        profile: { targetRole: 'Frontend' },
        preferences: { defaultDifficulty: 'Mid' },
        notifications: { dailyReminder: true },
        dailyReminderEnabled: true,
        dailyReminderTime: '19:00',
        timezone: 'Asia/Kolkata',
      };
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.findUnique.mockResolvedValue(mockSettings);

      const result = await service.getSettings('clerk_123');

      expect(result).toEqual(mockSettings);
    });

    it('returns safe reminder defaults for settings created before reminder fields existed', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.findUnique.mockResolvedValue({
        id: 'settings_legacy',
        userId: 'user_001',
        profile: null,
        preferences: null,
        notifications: null,
        dailyReminderEnabled: false,
        dailyReminderTime: '19:00',
        timezone: 'UTC',
      });

      await expect(service.getSettings('clerk_123')).resolves.toMatchObject({
        dailyReminderEnabled: false,
        dailyReminderTime: '19:00',
        timezone: 'UTC',
      });
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.getSettings('nonexistent');

      expect(result).toBeNull();
    });

    it('should return null if settings not found', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.findUnique.mockResolvedValue(null);

      const result = await service.getSettings('clerk_123');

      expect(result).toBeNull();
    });
  });

  describe('upsertSettings', () => {
    it('should create new settings', async () => {
      const mockSettings = {
        id: 'settings_001',
        userId: 'user_001',
        profile: { targetRole: 'Frontend' },
        preferences: null,
        notifications: null,
        dailyReminderEnabled: false,
        dailyReminderTime: '19:00',
        timezone: 'UTC',
      };
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue(mockSettings);

      const result = await service.upsertSettings('clerk_123', {
        profile: { targetRole: 'Frontend' },
      });

      expect(result).toEqual(mockSettings);
      expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
        create: {
          userId: 'user_001',
          profile: { targetRole: 'Frontend' },
        },
        update: {
          profile: { targetRole: 'Frontend' },
        },
      });
    });

    it('should update existing settings', async () => {
      const existingSettings = {
        id: 'settings_001',
        userId: 'user_001',
        profile: { targetRole: 'Backend' },
        preferences: { defaultDifficulty: 'Junior' },
        notifications: null,
        dailyReminderEnabled: false,
        dailyReminderTime: '19:00',
        timezone: 'UTC',
      };
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue(existingSettings);

      const result = await service.upsertSettings('clerk_123', {
        profile: { targetRole: 'Backend' },
        preferences: { defaultDifficulty: 'Junior' },
      });

      expect(result).toEqual(existingSettings);
    });

    it('should return null if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.upsertSettings('nonexistent', {});

      expect(result).toBeNull();
    });

    it('should handle partial updates', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue(mockUser);

      await service.upsertSettings('clerk_123', {
        notifications: { dailyReminder: false },
      });

      expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
        create: {
          userId: 'user_001',
          notifications: { dailyReminder: false },
          dailyReminderEnabled: false,
        },
        update: {
          notifications: { dailyReminder: false },
          dailyReminderEnabled: false,
        },
      });
    });

    it('persists daily reminder opt-in, local time, and timezone alongside legacy settings JSON', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue({});

      await service.upsertSettings('clerk_123', {
        notifications: {
          email: true,
          dailyReminder: true,
          dailyReminderTime: '19:00',
          timezone: 'Asia/Kolkata',
        },
      });

      expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
        create: {
          userId: 'user_001',
          notifications: {
            email: true,
            dailyReminder: true,
            dailyReminderTime: '19:00',
            timezone: 'Asia/Kolkata',
          },
          dailyReminderEnabled: true,
          dailyReminderTime: '19:00',
          timezone: 'Asia/Kolkata',
        },
        update: {
          notifications: {
            email: true,
            dailyReminder: true,
            dailyReminderTime: '19:00',
            timezone: 'Asia/Kolkata',
          },
          dailyReminderEnabled: true,
          dailyReminderTime: '19:00',
          timezone: 'Asia/Kolkata',
        },
      });
    });

    it('disables reminders when the settings request opts out of email', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue({});

      await service.upsertSettings('clerk_123', {
        notifications: { email: false, dailyReminder: true },
      });

      expect(prisma.userSettings.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ dailyReminderEnabled: false }),
          update: expect.objectContaining({ dailyReminderEnabled: false }),
        })
      );
    });

    it('should handle empty data', async () => {
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.userSettings.upsert.mockResolvedValue(mockUser);

      await service.upsertSettings('clerk_123', {});

      expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
        where: { userId: 'user_001' },
        create: { userId: 'user_001' },
        update: {},
      });
    });
  });

  it.each([
    [404, UnauthorizedException],
    [500, ServiceUnavailableException],
  ])('should turn a Clerk %i into a typed error', async (status, expected) => {
    prisma.user.findUnique.mockResolvedValue(null);
    mockGetClerkUser.mockRejectedValue(Object.assign(new Error('clerk'), { status }));

    await expect(service.findOrCreateUser('clerk_123')).rejects.toThrow(expected);
  });

  it('should mark an account deleted even when its profile is already gone', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await service.deleteUser('clerk_123');

    expect(redis.setCacheValue).toHaveBeenCalledWith('deleted-user:clerk_123', '1', 604_800);
  });

  it('should not recreate a deleted account from a late webhook', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    redis.getCacheValue.mockResolvedValue('1');

    await expect(service.createUser(mockClerkDto)).resolves.toBeNull();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
});
