import { z } from 'zod';

// Zod drops unknown keys, so new Clerk fields never break the webhook.
const userDataSchema = z.object({
  id: z.string().min(1),
  email_addresses: z.array(z.object({ id: z.string().optional(), email_address: z.string() })),
  primary_email_address_id: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  image_url: z.string().nullish(),
});

export const clerkWebhookEnvelopeSchema = z.object({ type: z.string(), data: z.unknown() });

export const clerkWebhookEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user.created'), data: userDataSchema }),
  z.object({ type: z.literal('user.updated'), data: userDataSchema }),
  z.object({ type: z.literal('user.deleted'), data: z.object({ id: z.string().min(1) }) }),
]);

export type ClerkUserData = z.infer<typeof userDataSchema>;

export const primaryEmailOf = ({ email_addresses, primary_email_address_id }: ClerkUserData) =>
  (
    email_addresses.find(({ id }) => id !== undefined && id === primary_email_address_id) ??
    email_addresses[0]
  )?.email_address;
