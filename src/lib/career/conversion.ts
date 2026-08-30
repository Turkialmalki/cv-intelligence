import { z } from "zod";

import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerEventType } from "./events";
import type { OfferRecommendation } from "./offer";
import { confirmedRatio, type CareerProfile } from "./profile";

/**
 * Lead conversion score — internal only.
 *
 * This never appears on a prospect's page. It answers one operator question:
 * *which of these people should I spend my next hour on?*
 *
 * Additive and explainable, not learned. A score with no visible reasoning is
 * a number the operator will stop trusting the first time it disagrees with
 * them, and then it is worse than nothing. Every point below is attached to a
 * signal with a label, and the UI shows the breakdown next to the badge.
 *
 * The weighting reflects something the existing pipeline data already shows:
 * behaviour beats fit. A mediocre-fit prospect who opened the preview three
 * times is a better use of an hour than a perfect-fit prospect who has not
 * opened it once.
 */

export const CONVERSION_VERSION = "conversion-1.0.0";

export const conversionReasonSchema = z.object({
  key: z.string(),
  points: z.number(),
  label: z.string(),
});
export type ConversionReason = z.infer<typeof conversionReasonSchema>;

export const CONVERSION_BANDS = ["cold", "warm", "hot", "won", "lost"] as const;
export type ConversionBand = (typeof CONVERSION_BANDS)[number];

export const conversionScoreSchema = z.object({
  score: z.number().int().min(0).max(100),
  band: z.enum(CONVERSION_BANDS),
  reasons: z.array(conversionReasonSchema),
  version: z.string(),
});
export type LeadConversionScore = z.infer<typeof conversionScoreSchema>;

/** Sources ordered by the intent they demonstrate. */
export const SOURCE_INTENT: Record<string, number> = {
  // Someone who came to us and asked for this.
  career_self_serve: 14,
  web: 12,
  referral: 10,
  inbound: 10,
  // The operator went looking for them.
  linkedin: 4,
  campaign: 3,
  import: 2,
};

export interface ConversionInputs {
  profile: CareerProfile;
  analysis: CareerPresenceAnalysis;
  offer: OfferRecommendation;
  source: string;
  /** Every career event recorded for this preview, any order. */
  events: ReadonlyArray<{ type: CareerEventType; createdAt: string }>;
  hasPaidOrder: boolean;
  /** True when the lead was explicitly closed as lost. */
  isLost?: boolean;
}

const RETURN_WINDOW_MS = 20 * 60 * 60 * 1000;

export function computeConversionScore(
  inputs: ConversionInputs,
): LeadConversionScore {
  if (inputs.hasPaidOrder) {
    return conversionScoreSchema.parse({
      score: 100,
      band: "won",
      reasons: [{ key: "purchased", points: 100, label: "Purchased" }],
      version: CONVERSION_VERSION,
    });
  }

  if (inputs.isLost) {
    return conversionScoreSchema.parse({
      score: 0,
      band: "lost",
      reasons: [{ key: "lost", points: 0, label: "Closed as lost" }],
      version: CONVERSION_VERSION,
    });
  }

  const reasons: ConversionReason[] = [];
  const { analysis, offer, events, source, profile } = inputs;

  /* --- Fit: how good a prospect this is on paper (max ~34) --------- */

  const intent = SOURCE_INTENT[source] ?? 4;
  reasons.push({
    key: "source",
    points: intent,
    label:
      intent >= 10
        ? `Came to us (${source})`
        : `Operator-sourced (${source})`,
  });

  // The gap is the product. A large gap means there is something real to sell
  // and something persuasive to show.
  const gapPoints =
    analysis.gap >= 20 ? 12 : analysis.gap >= 12 ? 9 : analysis.gap >= 6 ? 5 : 1;
  reasons.push({
    key: "gap",
    points: gapPoints,
    label: `Strength/presentation gap of ${analysis.gap}`,
  });

  // Career strength is willingness *and* ability to pay for career services.
  const strengthPoints =
    analysis.strengthIndex >= 70 ? 8 : analysis.strengthIndex >= 50 ? 5 : 2;
  reasons.push({
    key: "career_strength",
    points: strengthPoints,
    label: `Career strength ${analysis.strengthIndex}/100`,
  });

  const confidencePoints = Math.round(offer.confidence * 4);
  reasons.push({
    key: "offer_fit",
    points: confidencePoints,
    label: `Offer fit ${Math.round(offer.confidence * 100)}%`,
  });

  // A profile we could barely resolve produces a preview that will not
  // convince anyone, whatever the other signals say.
  const confirmed = confirmedRatio(profile);
  if (confirmed < 0.5) {
    reasons.push({
      key: "thin_evidence",
      points: -6,
      label: "Profile largely inferred",
    });
  }

  /* --- Behaviour: what they have actually done (max ~66) ----------- */

  const opens = events.filter(
    (event) => event.type === "preview_opened" || event.type === "preview_returned",
  );

  if (opens.length >= 4) {
    reasons.push({
      key: "opens_many",
      points: 20,
      label: `Preview opened ${opens.length} times`,
    });
  } else if (opens.length >= 2) {
    reasons.push({
      key: "opens_few",
      points: 14,
      label: `Preview opened ${opens.length} times`,
    });
  } else if (opens.length === 1) {
    reasons.push({ key: "opens_one", points: 8, label: "Preview opened" });
  } else if (events.some((event) => event.type === "preview_sent")) {
    reasons.push({ key: "sent_unopened", points: -4, label: "Sent, never opened" });
  }

  // A return on a different day is the strongest pre-purchase signal there
  // is — it means they thought about it after closing the tab.
  const timestamps = opens
    .map((event) => new Date(event.createdAt).getTime())
    .filter((time) => Number.isFinite(time))
    .sort((a, b) => a - b);
  const first = timestamps[0];
  const last = timestamps[timestamps.length - 1];
  if (first !== undefined && last !== undefined && last - first >= RETURN_WINDOW_MS) {
    reasons.push({
      key: "returned_later",
      points: 10,
      label: "Came back on a later day",
    });
  }

  if (events.some((event) => event.type === "transformation_viewed")) {
    reasons.push({
      key: "saw_transformation",
      points: 6,
      label: "Read the before/after",
    });
  }
  if (events.some((event) => event.type === "portfolio_preview_viewed")) {
    reasons.push({
      key: "saw_portfolio",
      points: 4,
      label: "Viewed the portfolio preview",
    });
  }
  if (events.some((event) => event.type === "offer_viewed")) {
    reasons.push({ key: "saw_offer", points: 8, label: "Viewed the offer" });
  }
  if (events.some((event) => event.type === "pricing_viewed")) {
    reasons.push({ key: "saw_pricing", points: 10, label: "Viewed pricing" });
  }
  if (events.some((event) => event.type === "checkout_started")) {
    reasons.push({ key: "checkout", points: 22, label: "Started checkout" });
  }

  const score = Math.max(
    0,
    Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0)),
  );

  return conversionScoreSchema.parse({
    score,
    band: score >= 62 ? "hot" : score >= 34 ? "warm" : "cold",
    reasons,
    version: CONVERSION_VERSION,
  });
}

/* -------------------------------------------------------------------------- */
/* Funnel status                                                              */
/* -------------------------------------------------------------------------- */

/**
 * The stage a career lead is at, derived rather than stored.
 *
 * Derived on purpose. The `leads.status` column already exists, already has a
 * CHECK constraint, and is already driven by the CV pipeline — adding a second
 * vocabulary to the same column would mean two systems fighting over one
 * field. This reads the facts (does a preview exist, was it sent, what has
 * been recorded against it) and names the stage, so the two pipelines can
 * describe the same lead without contradicting each other.
 */
export const FUNNEL_STAGES = [
  "new",
  "processing",
  "ready",
  "needs_review",
  "sent",
  "opened",
  "engaged",
  "hot",
  "checkout",
  "won",
  "lost",
] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export const FUNNEL_LABELS: Record<FunnelStage, { en: string; ar: string }> = {
  new: { en: "New", ar: "جديد" },
  processing: { en: "Processing", ar: "قيد المعالجة" },
  ready: { en: "Ready", ar: "جاهز" },
  needs_review: { en: "Needs review", ar: "يحتاج مراجعة" },
  sent: { en: "Sent", ar: "أُرسل" },
  opened: { en: "Opened", ar: "فُتح" },
  engaged: { en: "Engaged", ar: "متفاعل" },
  hot: { en: "Hot", ar: "ساخن" },
  checkout: { en: "Checkout", ar: "بدأ الدفع" },
  won: { en: "Won", ar: "عميل" },
  lost: { en: "Lost", ar: "مفقود" },
};

export interface FunnelInputs {
  previewStatus: string | null;
  sentAt: string | null;
  events: ReadonlyArray<{ type: CareerEventType }>;
  conversionBand: ConversionBand;
  hasPaidOrder: boolean;
  isLost: boolean;
}

export function deriveFunnelStage(inputs: FunnelInputs): FunnelStage {
  if (inputs.hasPaidOrder) return "won";
  if (inputs.isLost) return "lost";

  const types = new Set(inputs.events.map((event) => event.type));

  if (types.has("checkout_started")) return "checkout";
  if (inputs.conversionBand === "hot") return "hot";
  if (types.has("offer_viewed") || types.has("pricing_viewed")) return "engaged";
  if (types.has("preview_returned")) return "engaged";
  if (types.has("preview_opened")) return "opened";
  if (inputs.sentAt) return "sent";

  if (inputs.previewStatus === "needs_review") return "needs_review";
  if (inputs.previewStatus === "ready") return "ready";
  if (inputs.previewStatus === "processing") return "processing";
  return "new";
}
