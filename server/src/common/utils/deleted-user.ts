// Outlasts the session token, and a user.created webhook redelivered days after the deletion.
// Clerk never reuses an id, so a long life locks nobody else out.
export const DELETED_USER_TTL_SECONDS = 7 * 24 * 60 * 60;

export const deletedUserKey = (clerkUserId: string) => `deleted-user:${clerkUserId}`;
