export function toSubscriptionResponse(row: {
  id: string;
  planKey: string;
  status: string;
  shortUrl: string | null;
  currentStart: Date | null;
  currentEnd: Date | null;
  createdAt: Date;
  cancelAtPeriodEnd: boolean;
}) {
  return {
    id: row.id,
    plan: row.planKey,
    status: row.status,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    checkoutUrl: row.shortUrl,
    currentPeriodStart: row.currentStart,
    currentPeriodEnd: row.currentEnd,
    createdAt: row.createdAt,
  };
}

export function toRefundResponse(row: {
  id: string;
  chargeId: string;
  amountMinor: number;
  currency: string;
  razorpayRefundId: string | null;
  status: string;
  createdAt: Date;
  providerCreatedAt: Date | null;
}) {
  return {
    id: row.id,
    chargeId: row.chargeId,
    amountMinor: row.amountMinor,
    currency: row.currency,
    razorpayRefundId: row.razorpayRefundId,
    status: row.status,
    requestedAt: row.createdAt,
    providerCreatedAt: row.providerCreatedAt,
  };
}
