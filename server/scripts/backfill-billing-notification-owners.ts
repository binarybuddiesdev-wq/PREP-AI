// One-off and safe to repeat: billing notifications were filed under the Clerk id,
// while the inbox reads by the Mongo id.
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// The same notice may already exist under the new id; the old copy is then redundant.
const moveNotification = async (notificationId: string, userId: string) => {
  try {
    await prisma.inAppNotification.update({ where: { id: notificationId }, data: { userId } });
  } catch (error) {
    const isDuplicate =
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
    if (!isDuplicate) throw error;
    await prisma.inAppNotification.delete({ where: { id: notificationId } });
  }
};

try {
  const owners = await prisma.user.findMany({ select: { id: true, clerkUserId: true } });
  let handled = 0;
  for (const { id, clerkUserId } of owners) {
    const misfiled = await prisma.inAppNotification.findMany({
      where: { userId: clerkUserId },
      select: { id: true },
    });
    for (const notification of misfiled) await moveNotification(notification.id, id);
    handled += misfiled.length;
  }
  console.info(`Billing notification backfill complete: handled=${handled}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Notification backfill failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
