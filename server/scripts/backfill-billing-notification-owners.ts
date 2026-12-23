// One-off and safe to repeat: billing notifications were filed under the Clerk id,
// while the inbox reads by the Mongo id.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

try {
  const owners = await prisma.user.findMany({ select: { id: true, clerkUserId: true } });
  let moved = 0;
  for (const { id, clerkUserId } of owners) {
    const { count } = await prisma.inAppNotification.updateMany({
      where: { userId: clerkUserId },
      data: { userId: id },
    });
    moved += count;
  }
  console.info(`Billing notification backfill complete: moved=${moved}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Notification backfill failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
