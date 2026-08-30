/**
 * The lead lifecycle.
 *
 * A single ordered list, shared by the database constraint, the admin UI and
 * the follow-up engine. `rank` is what makes the pipeline monotonic: a lead
 * that has already paid must not be dragged back to "report viewed" because
 * they happened to reopen their report.
 */

export const LEAD_STATUSES = [
  "new",
  "cv_received",
  "analyzing",
  "report_ready",
  "report_sent",
  "report_viewed",
  "hot_lead",
  "checkout_started",
  "paid",
  "in_progress",
  "ready",
  "delivered",
  "upsell",
  "closed",
  "lost",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Statuses after which no automatic progression should ever occur. */
export const TERMINAL_STATUSES: ReadonlySet<LeadStatus> = new Set([
  "closed",
  "lost",
]);

const RANK: Record<LeadStatus, number> = LEAD_STATUSES.reduce(
  (acc, status, index) => {
    acc[status] = index;
    return acc;
  },
  {} as Record<LeadStatus, number>,
);

export function isLeadStatus(value: string): value is LeadStatus {
  return (LEAD_STATUSES as readonly string[]).includes(value);
}

export function statusRank(status: LeadStatus): number {
  return RANK[status];
}

/**
 * Advances a lead only forwards, and never out of a terminal state.
 * Returns the status that should be written, which may be the current one.
 */
export function advanceStatus(
  current: LeadStatus,
  next: LeadStatus,
): LeadStatus {
  if (TERMINAL_STATUSES.has(current)) return current;
  return statusRank(next) > statusRank(current) ? next : current;
}

export const LEAD_STATUS_LABELS: Record<
  LeadStatus,
  { en: string; ar: string }
> = {
  new: { en: "New", ar: "جديد" },
  cv_received: { en: "CV received", ar: "استُلمت السيرة" },
  analyzing: { en: "Analysing", ar: "قيد التحليل" },
  report_ready: { en: "Report ready", ar: "التقرير جاهز" },
  report_sent: { en: "Report sent", ar: "أُرسل التقرير" },
  report_viewed: { en: "Report viewed", ar: "شوهد التقرير" },
  hot_lead: { en: "Hot lead", ar: "عميل مهتم" },
  checkout_started: { en: "Checkout started", ar: "بدأ الدفع" },
  paid: { en: "Paid", ar: "مدفوع" },
  in_progress: { en: "In progress", ar: "قيد التنفيذ" },
  ready: { en: "Ready", ar: "جاهز للتسليم" },
  delivered: { en: "Delivered", ar: "تم التسليم" },
  upsell: { en: "Upsell", ar: "عرض إضافي" },
  closed: { en: "Closed", ar: "مغلق" },
  lost: { en: "Lost", ar: "مفقود" },
};

/** Coarse grouping used to colour the pipeline and to filter it. */
export type StatusGroup = "prospect" | "engaged" | "customer" | "closed";

export function statusGroup(status: LeadStatus): StatusGroup {
  if (status === "closed" || status === "lost") return "closed";
  if (statusRank(status) >= statusRank("paid")) return "customer";
  if (statusRank(status) >= statusRank("report_viewed")) return "engaged";
  return "prospect";
}
