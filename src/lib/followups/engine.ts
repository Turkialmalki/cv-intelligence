/**
 * The follow-up engine.
 *
 * Pure decision logic: given what we know about a lead right now, which
 * nudges are due? Nothing here sends anything or touches a database, which
 * is what makes the rules testable and what keeps "should we contact this
 * person" separate from "how do we contact them".
 *
 * Two rules are absolute and enforced here rather than at the send site:
 *   * a lead marked do-not-contact is never planned for anything;
 *   * a kind that has already been sent is never planned again.
 */

export const FOLLOW_UP_KINDS = [
  "report_not_opened",
  "report_opened_no_purchase",
  "checkout_abandoned",
  "delivery_followup",
  "linkedin_upsell",
  "portfolio_upsell",
] as const;

export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

export function isFollowUpKind(value: string): value is FollowUpKind {
  return (FOLLOW_UP_KINDS as readonly string[]).includes(value);
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * How long to wait before each nudge becomes due. Deliberately unhurried —
 * these are professionals being contacted about their own career, not a cart
 * abandonment flow, and same-day chasing reads as pressure.
 */
export const FOLLOW_UP_DELAYS: Record<FollowUpKind, number> = {
  report_not_opened: 2 * DAY,
  report_opened_no_purchase: 3 * DAY,
  checkout_abandoned: 1 * DAY,
  delivery_followup: 7 * DAY,
  linkedin_upsell: 3 * DAY,
  portfolio_upsell: 10 * DAY,
};

export const FOLLOW_UP_LABELS: Record<FollowUpKind, { en: string; ar: string }> = {
  report_not_opened: { en: "Report not opened", ar: "لم يُفتح التقرير" },
  report_opened_no_purchase: {
    en: "Opened, no purchase",
    ar: "فُتح دون شراء",
  },
  checkout_abandoned: { en: "Checkout abandoned", ar: "دفع لم يكتمل" },
  delivery_followup: { en: "Post-delivery check-in", ar: "متابعة بعد التسليم" },
  linkedin_upsell: { en: "LinkedIn upsell", ar: "عرض تحسين لينكدإن" },
  portfolio_upsell: { en: "Portfolio upsell", ar: "عرض الملف الشخصي" },
};

export interface FollowUpState {
  doNotContact: boolean;
  /** When the report email went out, if it did. */
  reportSentAt: string | null;
  firstViewedAt: string | null;
  checkoutStartedAt: string | null;
  hasPaidOrder: boolean;
  /** When the finished work was handed over, if it has been. */
  deliveredAt: string | null;
  /** Package id of the delivered order, which decides the next upsell. */
  deliveredPackageId: string | null;
  /** Kinds already sent or already queued — never planned twice. */
  existingKinds: readonly FollowUpKind[];
}

export interface PlannedFollowUp {
  kind: FollowUpKind;
  /** ISO timestamp at which this becomes due. May be in the past. */
  dueAt: string;
  reason: string;
}

function plus(iso: string, ms: number): string {
  return new Date(new Date(iso).getTime() + ms).toISOString();
}

/**
 * Plans every nudge this lead should eventually receive.
 *
 * The clock is deliberately not an input: each due date is derived from the
 * event that triggered it, so a plan computed today and a plan computed next
 * week produce identical timestamps. Deciding what is due *now* is
 * `dueNow`'s job.
 */
export function planFollowUps(state: FollowUpState): PlannedFollowUp[] {
  if (state.doNotContact) return [];

  const seen = new Set(state.existingKinds);
  const planned: PlannedFollowUp[] = [];

  const add = (kind: FollowUpKind, from: string, reason: string) => {
    if (seen.has(kind)) return;
    planned.push({ kind, dueAt: plus(from, FOLLOW_UP_DELAYS[kind]), reason });
    seen.add(kind);
  };

  // Post-purchase sequences take precedence: someone who has already bought
  // should never receive a "did you see your report?" nudge.
  if (state.deliveredAt) {
    if (state.deliveredPackageId === "full_transformation") {
      add(
        "linkedin_upsell",
        state.deliveredAt,
        "CV delivered — LinkedIn is the natural next step",
      );
    }
    if (state.deliveredPackageId === "career_presence") {
      add(
        "portfolio_upsell",
        state.deliveredAt,
        "Career presence delivered — a profile page extends it",
      );
    }
    add(
      "delivery_followup",
      state.deliveredAt,
      "Check how the delivered work is performing",
    );
    return planned;
  }

  if (state.hasPaidOrder) return planned;

  if (state.checkoutStartedAt) {
    add(
      "checkout_abandoned",
      state.checkoutStartedAt,
      "Checkout was started but never completed",
    );
  }

  if (state.firstViewedAt) {
    add(
      "report_opened_no_purchase",
      state.firstViewedAt,
      "Report was read but no service was chosen",
    );
  } else if (state.reportSentAt) {
    add(
      "report_not_opened",
      state.reportSentAt,
      "Report was sent but has never been opened",
    );
  }

  return planned;
}

/** The subset of a plan that is due at `now`. */
export function dueNow(
  planned: readonly PlannedFollowUp[],
  now: Date = new Date(),
): PlannedFollowUp[] {
  return planned.filter((p) => new Date(p.dueAt).getTime() <= now.getTime());
}
