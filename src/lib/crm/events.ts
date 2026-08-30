import { z } from "zod";

/**
 * Report engagement events.
 *
 * Deliberately a closed set, mirrored by a CHECK constraint in the database.
 * Nothing here carries CV content, free text from the candidate, or anything
 * that would identify them beyond the analysis they are already attached to.
 */

export const REPORT_EVENT_TYPES = [
  "report_created",
  "report_sent",
  "report_opened",
  "report_return_visit",
  "section_viewed",
  "before_after_viewed",
  "pricing_viewed",
  "package_selected",
  "checkout_started",
  "payment_completed",
  "upsell_viewed",
  "upsell_purchased",
] as const;

export type ReportEventType = (typeof REPORT_EVENT_TYPES)[number];

export const reportEventTypeSchema = z.enum(REPORT_EVENT_TYPES);

/**
 * Event metadata is constrained rather than free-form: a beacon endpoint is
 * publicly reachable with only a token, so an unbounded JSON blob would be an
 * open write into the database.
 */
export const reportEventMetadataSchema = z
  .object({
    section: z.string().max(48).optional(),
    packageId: z.string().max(64).optional(),
  })
  .strict();

export type ReportEventMetadata = z.infer<typeof reportEventMetadataSchema>;

/** The public beacon contract. */
export const reportEventRequestSchema = z.object({
  type: reportEventTypeSchema,
  sessionId: z.string().min(8).max(64),
  metadata: reportEventMetadataSchema.optional(),
});

export type ReportEventRequest = z.infer<typeof reportEventRequestSchema>;

/**
 * Events the candidate's browser is allowed to report. Everything else
 * (`report_created`, `report_sent`, `payment_completed`, …) is written
 * server-side only, because those assert facts the client cannot know.
 */
export const CLIENT_REPORTABLE_EVENTS: ReadonlySet<ReportEventType> = new Set([
  "report_opened",
  "report_return_visit",
  "section_viewed",
  "before_after_viewed",
  "pricing_viewed",
  "package_selected",
  "upsell_viewed",
]);
