import { z } from "zod";

/**
 * Career preview engagement events.
 *
 * A closed vocabulary, mirrored by a CHECK constraint in the database. What
 * is deliberately absent is as important as what is here: no scroll depth, no
 * mouse position, no dwell timers, no fingerprint. Every event below either
 * moves a lead through the funnel or answers a question about why the funnel
 * leaks. Anything that does neither is surveillance, not analytics.
 *
 * `sessionId` is a random per-tab string. It distinguishes "came back
 * tomorrow" from "scrolled up and down", and it is not an identity.
 */

export const CAREER_EVENT_TYPES = [
  // Pipeline milestones, written server-side.
  "lead_created",
  "profile_resolved",
  "analysis_completed",
  "preview_generated",
  "preview_sent",

  // Prospect behaviour.
  "preview_opened",
  "preview_returned",
  "headline_viewed",
  "analysis_viewed",
  "transformation_viewed",
  "cv_preview_viewed",
  "linkedin_preview_viewed",
  "before_after_viewed",
  "portfolio_preview_viewed",

  // Showroom conversion surface. `preview_opened` already means "the
  // showroom was opened"; renaming it would orphan every existing row, so
  // these widen the funnel rather than restate its entry.
  "cv_card_viewed",
  "cv_unlock_clicked",
  "linkedin_offer_clicked",
  "portfolio_offer_clicked",
  "complete_presence_viewed",
  "complete_presence_clicked",

  // The full rebuilt CV surface. The page now renders the whole document for
  // free and sells the ability to take it away, so the funnel needs to
  // distinguish "read their rebuilt CV" from "tried to extract it".
  "full_cv_viewed",
  /**
   * A copy, cut, right-click or print was intercepted on the preview.
   *
   * The highest-intent signal on the page and the reason it is worth
   * recording: somebody trying to copy their rebuilt CV has already decided
   * they want it. It counts attempts, and stores nothing about what was
   * selected or where — that would be surveillance of a person reading their
   * own document.
   */
  "cv_copy_blocked",

  "offer_viewed",
  "pricing_viewed",
  "cta_clicked",

  // Commercial outcomes.
  "checkout_started",
  "payment_completed",
  /** A paid export was produced and handed over. Written server-side only. */
  "cv_exported",
] as const;

export type CareerEventType = (typeof CAREER_EVENT_TYPES)[number];

export const careerEventTypeSchema = z.enum(CAREER_EVENT_TYPES);

/**
 * Constrained rather than free-form: the beacon is reachable with nothing but
 * a token, so an open JSON blob would be an unauthenticated write into the
 * database.
 */
export const careerEventMetadataSchema = z
  .object({
    section: z.string().max(48).optional(),
    packageId: z.string().max(64).optional(),
    /**
     * Which file the buyer took. Written server-side by the export route only
     * — it is not in the client-reportable set, so the beacon cannot set it.
     */
    format: z.enum(["txt", "md"]).optional(),
    /**
     * How the extraction attempt was made: `copy`, `cut`, `contextmenu`,
     * `print`. A closed set, and never what was selected.
     */
    via: z.enum(["copy", "cut", "contextmenu", "print"]).optional(),
  })
  .strict();

export type CareerEventMetadata = z.infer<typeof careerEventMetadataSchema>;

export const careerEventRequestSchema = z.object({
  type: careerEventTypeSchema,
  sessionId: z.string().min(8).max(64),
  metadata: careerEventMetadataSchema.optional(),
});

export type CareerEventRequest = z.infer<typeof careerEventRequestSchema>;

/**
 * The subset a browser is allowed to report.
 *
 * Everything else asserts a fact the client cannot know — that a preview was
 * generated, that it was sent, that money moved — and is written server-side
 * only.
 */
export const CLIENT_REPORTABLE_CAREER_EVENTS: ReadonlySet<CareerEventType> =
  new Set([
    "preview_opened",
    "preview_returned",
    "headline_viewed",
    "analysis_viewed",
    "transformation_viewed",
    "cv_preview_viewed",
    "linkedin_preview_viewed",
    "before_after_viewed",
    "portfolio_preview_viewed",
    "cv_card_viewed",
    "cv_unlock_clicked",
    "linkedin_offer_clicked",
    "portfolio_offer_clicked",
    "complete_presence_viewed",
    "complete_presence_clicked",
    "full_cv_viewed",
    "cv_copy_blocked",
    "offer_viewed",
    "pricing_viewed",
    "cta_clicked",
  ]);

export const CAREER_EVENT_LABELS: Record<
  CareerEventType,
  { en: string; ar: string }
> = {
  lead_created: { en: "Lead created", ar: "أُنشئ العميل المحتمل" },
  profile_resolved: { en: "Profile resolved", ar: "تم جلب الملف" },
  analysis_completed: { en: "Analysis completed", ar: "اكتمل التحليل" },
  preview_generated: { en: "Preview generated", ar: "أُنشئت المعاينة" },
  preview_sent: { en: "Preview sent", ar: "أُرسلت المعاينة" },
  preview_opened: { en: "Preview opened", ar: "فُتحت المعاينة" },
  preview_returned: { en: "Returned to preview", ar: "عاد إلى المعاينة" },
  headline_viewed: { en: "Read the positioning", ar: "قرأ التموضع" },
  analysis_viewed: { en: "Read the analysis", ar: "قرأ التحليل" },
  transformation_viewed: { en: "Read the before/after", ar: "قرأ قبل/بعد" },
  cv_preview_viewed: { en: "Viewed the CV preview", ar: "شاهد معاينة السيرة" },
  before_after_viewed: { en: "Read the before/after", ar: "قرأ قبل/بعد" },
  linkedin_preview_viewed: {
    en: "Viewed the LinkedIn concept",
    ar: "شاهد مفهوم لينكدإن",
  },
  portfolio_preview_viewed: {
    en: "Viewed portfolio preview",
    ar: "شاهد معاينة الملف الشخصي",
  },
  cv_card_viewed: { en: "Saw the CV card", ar: "شاهد بطاقة السيرة" },
  cv_unlock_clicked: { en: "Clicked unlock CV", ar: "ضغط فتح السيرة" },
  linkedin_offer_clicked: {
    en: "Clicked the LinkedIn offer",
    ar: "ضغط عرض لينكدإن",
  },
  portfolio_offer_clicked: {
    en: "Clicked the portfolio offer",
    ar: "ضغط عرض الصفحة الشخصية",
  },
  complete_presence_viewed: {
    en: "Saw complete presence",
    ar: "شاهد الحضور الكامل",
  },
  complete_presence_clicked: {
    en: "Clicked complete presence",
    ar: "ضغط الحضور الكامل",
  },
  offer_viewed: { en: "Viewed the offer", ar: "شاهد العرض" },
  pricing_viewed: { en: "Viewed pricing", ar: "شاهد الأسعار" },
  cta_clicked: { en: "Clicked the call to action", ar: "ضغط على زر الإجراء" },
  full_cv_viewed: { en: "Read the rebuilt CV", ar: "قرأ السيرة المعاد بناؤها" },
  cv_copy_blocked: {
    en: "Tried to copy the CV",
    ar: "حاول نسخ السيرة",
  },
  checkout_started: { en: "Started checkout", ar: "بدأ الدفع" },
  payment_completed: { en: "Paid", ar: "أتمّ الدفع" },
  cv_exported: { en: "Downloaded the CV", ar: "نزّل السيرة" },
};
