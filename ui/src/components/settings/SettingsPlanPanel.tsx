import { useState } from 'react';
import { ArrowUpRight, Check, LoaderCircle, ShieldCheck } from 'lucide-react';

import type { IPaymentSubscription, PaymentPlan } from '@/core';
import { formatDate, safeRazorpayCheckoutUrl } from '@/utils';

import type { ISettingsPlanPanelProps } from './SettingsPlanPanel.types';
import { SettingsUsageMetric } from './SettingsUsageMetric';

const PLAN_OPTIONS: readonly {
  plan: PaymentPlan;
  period: string;
  detail: string;
  features: readonly string[];
}[] = [
  {
    plan: 'monthly',
    period: 'Monthly',
    detail: 'per month',
    features: [
      'Higher daily practice limits',
      'More questions per session',
      'More daily coding solutions',
      'More AI reviews',
    ],
  },
  {
    plan: 'yearly',
    period: 'Yearly',
    detail: 'per year',
    features: [
      'Higher daily practice limits',
      'More questions per session',
      'More daily coding solutions',
      'More AI reviews',
    ],
  },
];

const ENDED_STATUSES = ['cancelled', 'completed', 'expired'];

const getPlanLabel = (role: string): string => {
  if (role === 'ADMIN') return 'Admin access';
  return role === 'PREMIUM' ? 'Premium plan' : 'Free plan';
};

const getSubscriptionLabel = (subscription: IPaymentSubscription): string => {
  if (subscription.cancelAtPeriodEnd) return 'Cancellation scheduled';
  switch (subscription.status) {
    case 'creating':
      return 'Preparing checkout';
    case 'created':
      return 'Checkout ready';
    case 'authenticated':
      return 'Payment confirmation pending';
    case 'active':
      return 'Active';
    case 'pending':
      return 'Payment pending';
    case 'halted':
      return 'Payment needs attention';
    case 'paused':
      return 'Paused';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Completed';
    case 'expired':
      return 'Expired';
  }
};

const PLAN_DESCRIPTIONS: Record<string, string> = {
  PREMIUM: 'Premium access with expanded daily limits',
  ADMIN: 'Administrative access includes all product capabilities.',
  FREE: 'Basic access with daily limits',
};

export const SettingsPlanPanel = (props: ISettingsPlanPanelProps) => {
  const { role, usage, billing, localTestMode } = props;
  const [selectedPlan, setSelectedPlan] = useState<PaymentPlan>('yearly');
  const [isConfirmingCancellation, setIsConfirmingCancellation] = useState(false);
  const subscription = billing.subscription ?? billing.createdSubscription;
  const checkoutUrl = safeRazorpayCheckoutUrl(subscription?.checkoutUrl);
  // Whatever the role says, a live subscription may still charge, so it must be cancellable.
  const canCancel =
    Boolean(subscription) &&
    !['creating', ...ENDED_STATUSES].includes(subscription?.status ?? '') &&
    !subscription?.cancelAtPeriodEnd;
  const isPaidCycleRunning = subscription?.status === 'active';
  const premiumEndDate = subscription?.currentPeriodEnd
    ? formatDate(subscription.currentPeriodEnd)
    : null;
  // A checkout still being created can be started again; the server settles the abandoned one.
  const isSubscriptionInProgress =
    Boolean(subscription) && !['creating', ...ENDED_STATUSES].includes(subscription?.status ?? '');

  const renderUsage = () => {
    if (usage.isLoading) {
      return (
        <p role="status" className="flex min-h-20 items-center gap-2 text-xs text-[var(--dim)]">
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Loading usage
        </p>
      );
    }
    if (usage.errorMessage) {
      return (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--danger-strong)]">{usage.errorMessage}</p>
          <button
            type="button"
            onClick={usage.onRetry}
            className="min-h-8 rounded-md px-2 text-xs font-semibold text-[var(--accent-strong)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            Retry usage
          </button>
        </div>
      );
    }
    if (usage.theoryStats && usage.codingStats) {
      return (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Daily limits">
          <SettingsUsageMetric
            label="Practice Sessions"
            value={`${usage.theoryStats.dailySessions.used} / ${usage.theoryStats.dailySessions.limit}`}
          />
          <SettingsUsageMetric
            label="Questions per Session"
            value={`${usage.theoryStats.questionsPerSession}`}
          />
          <SettingsUsageMetric
            label="Coding Problems"
            value={`${usage.codingStats.dailySolved.used} / ${usage.codingStats.dailySolved.limit}`}
          />
          <SettingsUsageMetric
            label="AI Reviews"
            value={`${usage.codingStats.dailyReviews.used} / ${usage.codingStats.dailyReviews.limit}`}
          />
        </dl>
      );
    }
    return <p className="text-xs text-[var(--dim)]">Usage details are not available yet.</p>;
  };

  const renderBilling = () => {
    if (billing.isLoading) {
      return (
        <p role="status" className="mt-4 flex items-center gap-2 text-xs text-[var(--dim)]">
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Loading subscription details
        </p>
      );
    }
    if (billing.errorMessage) {
      return (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--danger-strong)]">{billing.errorMessage}</p>
          <button
            type="button"
            onClick={billing.onRetry}
            className="min-h-8 rounded-md px-2 text-xs font-semibold text-[var(--accent-strong)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            Retry subscription
          </button>
        </div>
      );
    }
    if (subscription) {
      return (
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-medium text-[var(--text)]">
            {getSubscriptionLabel(subscription)}
          </p>
          {subscription.cancelAtPeriodEnd && premiumEndDate && (
            <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
              Premium access remains available until {premiumEndDate}.
            </p>
          )}
          {subscription.status === 'active' && role !== 'PREMIUM' && (
            <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
              Razorpay reports an active subscription. PrepAI will apply Premium access after server
              verification.
            </p>
          )}
          {['creating', 'created', 'authenticated', 'pending', 'halted'].includes(
            subscription.status
          ) && (
            <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
              Payment is not confirmed yet. Your plan updates after Razorpay confirms it.
            </p>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <section aria-label="Plan and billing" className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-h)]">Your Plan</h2>
      </div>

      {localTestMode?.available ? (
        <section
          aria-label="Local test mode"
          className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-bg)] p-4"
        >
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={localTestMode.isEnabled}
              onChange={(event) => localTestMode.onChange(event.currentTarget.checked)}
              className="mt-1 size-4 accent-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            />
            <span>
              <span className="block text-sm font-semibold text-[var(--text-h)]">
                Enable local test mode
              </span>
              <span className="mt-1 block text-xs leading-5 text-[var(--dim)]">
                Raises practice and coding test limits in this development server. Practice sessions
                can use up to {localTestMode.maxQuestionsPerSession} questions. Admin access is not
                changed.
              </span>
            </span>
          </label>
        </section>
      ) : null}

      <section
        aria-label="Current plan"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >
        <div className="mb-7 flex items-center gap-4">
          <span
            className={`inline-flex min-h-7 items-center rounded-lg px-3 text-xs font-bold uppercase tracking-wide ${role === 'PREMIUM' || role === 'ADMIN' ? 'bg-[var(--accent-bg)] text-[var(--accent-strong)]' : 'bg-[var(--bg2)] text-[var(--dim)]'}`}
          >
            {role === 'ADMIN' || role === 'PREMIUM' ? role : 'FREE'}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-[var(--text-h)]">{getPlanLabel(role)}</h3>
            <p className="text-xs leading-5 text-[var(--dim)]">
              {PLAN_DESCRIPTIONS[role] ?? PLAN_DESCRIPTIONS.FREE}
            </p>
          </div>
          {(role === 'PREMIUM' || role === 'ADMIN') && (
            <ShieldCheck
              aria-hidden="true"
              className="size-5 shrink-0 text-[var(--accent-strong)]"
            />
          )}
        </div>

        {renderBilling()}

        {checkoutUrl && (
          <a
            href={checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--accent-border)] px-3 text-xs font-semibold text-[var(--accent-strong)] transition hover:bg-[var(--accent-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Continue to secure checkout
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </a>
        )}
        {subscription && !checkoutUrl && ['creating', 'created'].includes(subscription.status) && (
          <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--danger-strong)]">
              A secure checkout link is not available. Refresh the subscription before continuing.
            </p>
            <button
              type="button"
              onClick={billing.onRetry}
              className="min-h-8 rounded-md px-2 text-xs font-semibold text-[var(--accent-strong)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              Refresh subscription
            </button>
          </div>
        )}

        {canCancel && (
          <div className="mt-4 border-t border-[var(--border)] pt-3">
            {isConfirmingCancellation ? (
              <div className="space-y-3" role="group" aria-label="Confirm cancellation">
                <p className="text-xs leading-5 text-[var(--text)]">
                  {isPaidCycleRunning
                    ? `Cancellation takes effect at the end of the current paid period${premiumEndDate ? ` on ${premiumEndDate}` : ''}. Premium remains available until then.`
                    : 'This subscription is not active, so cancellation takes effect immediately.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={billing.isCancelling}
                    onClick={() => {
                      billing.onCancelSubscription();
                      setIsConfirmingCancellation(false);
                    }}
                    className="min-h-9 rounded-lg border border-[var(--red-bg)] px-3 text-xs font-semibold text-[var(--danger-strong)] hover:bg-[var(--red-bg)] focus-visible:outline-2 focus-visible:outline-[var(--danger-strong)] disabled:opacity-60"
                  >
                    {billing.isCancelling ? 'Scheduling cancellation…' : 'Confirm cancellation'}
                  </button>
                  <button
                    type="button"
                    disabled={billing.isCancelling}
                    onClick={() => setIsConfirmingCancellation(false)}
                    className="min-h-9 rounded-lg px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-60"
                  >
                    {isPaidCycleRunning ? 'Keep Premium' : 'Keep subscription'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsConfirmingCancellation(true)}
                className="min-h-9 rounded-lg px-2 text-xs font-semibold text-[var(--dim)] underline decoration-[var(--faint)] underline-offset-2 hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                Cancel subscription
              </button>
            )}
            {billing.cancelErrorMessage && (
              <p role="alert" className="mt-2 text-xs text-[var(--danger-strong)]">
                {billing.cancelErrorMessage}
              </p>
            )}
          </div>
        )}

        {renderUsage()}
      </section>

      {role !== 'PREMIUM' && role !== 'ADMIN' && !isSubscriptionInProgress && (
        <section aria-label="Upgrade plan" className="space-y-6">
          <div>
            <h3 className="text-[1.1rem] font-semibold text-[var(--text-h)]">Upgrade to Premium</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Higher daily limits and access to the Premium features available in PrepAI.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {PLAN_OPTIONS.map((option) => (
              <button
                key={option.plan}
                type="button"
                aria-pressed={selectedPlan === option.plan}
                onClick={() => setSelectedPlan(option.plan)}
                className={`min-h-[13.1rem] rounded-xl border px-4 py-5 text-center transition focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${selectedPlan === option.plan ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]' : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--border2)]'}`}
              >
                <span className="block text-sm font-semibold text-[var(--text-h)]">
                  {option.period}
                </span>
                <span className="mt-1 block text-xs text-[var(--dim)]">{option.detail}</span>
                <ul className="mt-3 space-y-1 text-left text-xs leading-5 text-[var(--dim)]">
                  {option.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-1 size-3 shrink-0 text-[var(--accent-strong)]"
                      />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </button>
            ))}
          </div>
          <p className="flex items-center gap-1.5 text-[11px] leading-5 text-[var(--dim)]">
            <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
            Price is shown by Razorpay in its secure checkout.
          </p>
          <button
            type="button"
            disabled={billing.isCreating || Boolean(billing.createdSubscription)}
            onClick={() => billing.onCreateCheckout(selectedPlan)}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-zinc-950 transition hover:bg-[var(--accent2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-wait disabled:opacity-60"
          >
            {billing.isCreating ? (
              <>
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                Starting checkout…
              </>
            ) : (
              'Upgrade to Premium'
            )}
          </button>
        </section>
      )}
    </section>
  );
};
