import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.service.js';
import { ERROR_MESSAGES } from '@/common/constants/api.constants.js';

export async function requireUserRole(
  prisma: Pick<PrismaService, 'user'>,
  clerkUserId: string
): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { clerkUserId },
    select: { role: true },
  });
  if (!user) throw new NotFoundException(ERROR_MESSAGES.USER_NOT_FOUND);
  return user.role;
}
