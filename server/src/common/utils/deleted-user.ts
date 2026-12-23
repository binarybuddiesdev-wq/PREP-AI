// Clerk session tokens live for about a minute; the marker only has to outlast them.
export const DELETED_USER_TTL_SECONDS = 3_600;

export const deletedUserKey = (clerkUserId: string) => `deleted-user:${clerkUserId}`;
