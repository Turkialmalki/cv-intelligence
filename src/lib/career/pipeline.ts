import "server-only";

import { previewUrlFor, previewUrlForToken } from "./previewUrl";
import { getServicePackages } from "../packages";

import { enhanceIntelligence, careerAiProvider, emptyUsage } from "./ai";
import { analyzeCareerPresence } from "./analysis";
import { computeConversionScore } from "./conversion";
import { generateIntelligence } from "./intelligence";
import { recommendOffer } from "./offer";
import { generateOutreach } from "./outreach";
import type { CareerProfile } from "./profile";
import { runQualityGate } from "./quality";
import { rewriteCareerDocument } from "./rewrite";
import {
  getLatestPreviewForLead,
  latestCvScoreForLead,
  paidPackagesForLead,
  recordCareerEvent,
  savePreview,
  type CareerPreviewRecord,
} from "./repository";
import { resolveCareerProfile, type ProfileSourceInput } from "./sources";

/**
 * The generation pipeline.
 *
 * Acquire → normalise → analyse → intelligence → offer → preview → outreach,
 * in one pass, with every step reported so the operator sees the checklist
 * §23 asks for rather than a spinner.
 *
 * Cost discipline is structural rather than advisory, and the shape of it
 * changed when the showroom started rendering the whole rebuilt CV.
 *
 * **Findings are free.** Everything numeric — the score, the dimensions, the
 * offer — is computed in TypeScript. The same profile always yields the same
 * analysis, and re-running it costs nothing. No model produces a finding.
 *
 * **Prose costs one call.** `enhanceIntelligence` rewrites the analysis into
 * better sentences, once, after the analysis is complete and verified.
 *
 * **The CV costs one call per section.** `rewriteCareerDocument` deliberately
 * does not batch: a model handed a whole career redistributes facts between
 * roles, and scoping each call to one bullet makes that structurally
 * impossible rather than merely unlikely. It is bounded, it runs once per
 * preview rather than once per view, and the result is stored — see 0017.
 *
 * Every one of those calls degrades to deterministic output on failure, so
 * the pipeline has no step that can fail because a model did.
 */

export const PIPELINE_STEPS = [
  "profile_acquired",
  "data_normalised",
  "evidence_verified",
  "intelligence_generated",
  "cv_rewritten",
  "transformation_selected",
  "positioning_generated",
  "offer_selected",
  "preview_created",
  "outreach_generated",
  "tracking_enabled",
] as const;

export type PipelineStepId = (typeof PIPELINE_STEPS)[number];

export const STEP_LABELS: Record<PipelineStepId, string> = {
  profile_acquired: "Profile acquired",
  data_normalised: "Career data normalised",
  evidence_verified: "Evidence verified",
  intelligence_generated: "Career intelligence generated",
  cv_rewritten: "CV rewritten section by section",
  transformation_selected: "Best transformation selected",
  positioning_generated: "Recommended positioning generated",
  offer_selected: "Offer selected",
  preview_created: "Personal preview created",
  outreach_generated: "Outreach generated",
  tracking_enabled: "Tracking enabled",
};

export interface PipelineStep {
  id: PipelineStepId;
  label: string;
  status: "done" | "skipped" | "failed";
  detail: string | null;
}

export interface GeneratePreviewInput extends ProfileSourceInput {
  leadId: string;
  /** Reuse this row and its URL instead of minting a new one. */
  previewId?: string | null;
  source: string;
  senderName?: string | null;
}

export interface GeneratePreviewResult {
  ok: boolean;
  preview: CareerPreviewRecord | null;
  steps: PipelineStep[];
  /** Set when acquisition failed and the operator must supply something. */
  fallback: Awaited<ReturnType<typeof resolveCareerProfile>>["fallback"];
  previewUrl: string | null;
  message: string;
}

/**
 * The token URL, for callers holding only a token.
 *
 * Re-exported here so the scheduled follow-up sender and the admin actions
 * keep their existing import. New code should prefer `previewUrlFor`, which
 * emits the friendly form when the preview has one.
 */
export const careerPreviewUrl = previewUrlForToken;

export async function generateCareerPreview(
  input: GeneratePreviewInput,
): Promise<GeneratePreviewResult> {
  const startedAt = Date.now();
  const steps: PipelineStep[] = [];

  const step = (
    id: PipelineStepId,
    status: PipelineStep["status"],
    detail: string | null = null,
  ) => {
    steps.push({ id, label: STEP_LABELS[id], status, detail });
  };

  /* --- 1. Acquire ------------------------------------------------------- */

  const acquisition = await resolveCareerProfile(input);

  if (!acquisition.ok || !acquisition.profile) {
    step("profile_acquired", "failed", acquisition.fallback?.title ?? null);
    return {
      ok: false,
      preview: null,
      steps,
      fallback: acquisition.fallback,
      previewUrl: null,
      message:
        acquisition.fallback?.detail ??
        "The profile could not be resolved automatically.",
    };
  }

  const profile: CareerProfile = acquisition.profile;
  step("profile_acquired", "done", acquisition.detail);
  step(
    "data_normalised",
    "done",
    `${profile.experience.length} roles, ${profile.skills.length} skills`,
  );

  /* --- 2. Analyse (deterministic) --------------------------------------- */

  const analysis = analyzeCareerPresence(profile);

  /* --- 3. Intelligence -------------------------------------------------- */

  const deterministic = generateIntelligence(profile, analysis);

  // The single model call, if one is configured. It runs after the analysis
  // is complete, so a failure costs prose quality and nothing else.
  const { intelligence, usage } =
    careerAiProvider() === "none"
      ? { intelligence: deterministic, usage: emptyUsage("none") }
      : await enhanceIntelligence(profile, analysis, deterministic);

  step(
    "intelligence_generated",
    "done",
    intelligence.generatedBy === "ai_assisted"
      ? `Presence ${analysis.score}/100 · model-polished`
      : `Presence ${analysis.score}/100 · deterministic`,
  );

  step(
    "transformation_selected",
    intelligence.transformation ? "done" : "skipped",
    intelligence.transformation
      ? `${intelligence.additionalCount} further improvements identified`
      : "Not enough described work to rewrite",
  );

  step(
    "positioning_generated",
    "done",
    intelligence.headline.proposed.slice(0, 80),
  );

  /* --- 4. Offer --------------------------------------------------------- */

  const [purchased, cvScore, packages] = await Promise.all([
    paidPackagesForLead(input.leadId),
    latestCvScoreForLead(input.leadId),
    getServicePackages({ includeUpsells: true }),
  ]);

  const offer = recommendOffer({
    profile,
    analysis,
    cvScore,
    purchasedPackages: purchased,
  });

  const offerPackage = offer.primaryOffer
    ? packages.find((entry) => entry.id === offer.primaryOffer)
    : undefined;

  step(
    "offer_selected",
    offer.primaryOffer ? "done" : "skipped",
    offer.primaryOffer
      ? `${offerPackage?.name ?? offer.primaryOffer} (${Math.round(offer.confidence * 100)}% confidence)`
      : "Nothing further worth recommending",
  );

  /* --- 4b. Rewrite the document ----------------------------------------- */

  /*
   * The whole CV, section by section, once.
   *
   * This is what the showroom renders for free, so it is generated here rather
   * than at request time: with a model configured it is one call per bullet,
   * and recomputing on every page view would be both the largest cost in the
   * product and a correctness bug — the same link would show a different
   * document on a second visit.
   *
   * It never throws. With no model configured every section falls back to the
   * deterministic rewriter, which is a complete, publishable CV.
   */
  const rewrite = await rewriteCareerDocument(profile);

  step(
    "cv_rewritten",
    rewrite.sections.length > 0 ? "done" : "skipped",
    rewrite.sections.length > 0
      ? `${rewrite.sections.length} sections · ${rewrite.accepted} model-written · ${rewrite.rejected} refused`
      : "Nothing substantial enough to rewrite",
  );

  /* --- 5. Quality gate -------------------------------------------------- */

  const quality = runQualityGate({
    profile,
    analysis,
    intelligence,
    hasPreviewUrl: true,
    hasOffer: packages.some((entry) => entry.price !== null),
  });

  step(
    "evidence_verified",
    quality.status === "ready" ? "done" : "failed",
    quality.status === "ready"
      ? `${quality.passed.length} checks passed`
      : (quality.issues.find((issue) => issue.severity === "blocking")?.message ??
        null),
  );

  /* --- 6. Persist, then build outreach around the real URL -------------- */

  // Written first so the outreach message can carry the actual link rather
  // than a placeholder that has to be substituted later.
  const existing = input.previewId
    ? null
    : await getLatestPreviewForLead(input.leadId);
  const previewId = input.previewId ?? existing?.id ?? null;

  const saved = await savePreview({
    leadId: input.leadId,
    previewId,
    status:
      quality.status === "ready" && !rewrite.needsReview
        ? "ready"
        : "needs_review",
    source: acquisition.sourceId,
    sourceDetail: acquisition.detail,
    linkedinUrl: input.linkedinUrl ?? null,
    locale: input.locale,
    profile,
    analysis,
    intelligence,
    offer,
    outreach: null,
    quality,
    rewrite,
    presenceScore: analysis.score,
    conversionScore: null,
    aiProvider: usage.provider,
    aiModel: usage.model,
    estimatedAiCost: usage.estimatedCost,
    processingMs: Date.now() - startedAt,
  });

  // The friendly form where it exists — this is the link that goes into the
  // outreach message, so it is the one a prospect actually sees.
  const url = previewUrlFor(saved);

  const outreach = generateOutreach({
    profile,
    analysis,
    intelligence,
    previewUrl: url,
    senderName: input.senderName ?? null,
  });

  const conversion = computeConversionScore({
    profile,
    analysis,
    offer,
    source: input.source,
    events: [],
    hasPaidOrder: purchased.length > 0,
  });

  const preview = await savePreview({
    leadId: input.leadId,
    previewId: saved.id,
    status: saved.status,
    source: acquisition.sourceId,
    sourceDetail: acquisition.detail,
    linkedinUrl: input.linkedinUrl ?? null,
    locale: input.locale,
    profile,
    analysis,
    intelligence,
    offer,
    outreach,
    quality,
    rewrite,
    presenceScore: analysis.score,
    conversionScore: conversion.score,
    aiProvider: usage.provider,
    aiModel: usage.model,
    estimatedAiCost: usage.estimatedCost,
    processingMs: Date.now() - startedAt,
  });

  step("preview_created", "done", url);
  step("outreach_generated", "done", `${outreach.messages.length} messages ready`);

  /* --- 7. Tracking ------------------------------------------------------ */

  await recordCareerEvent({
    previewId: preview.id,
    leadId: input.leadId,
    type: "profile_resolved",
  });
  await recordCareerEvent({
    previewId: preview.id,
    leadId: input.leadId,
    type: "analysis_completed",
  });
  await recordCareerEvent({
    previewId: preview.id,
    leadId: input.leadId,
    type: "preview_generated",
  });

  step("tracking_enabled", "done", null);

  return {
    ok: true,
    preview,
    steps,
    fallback: null,
    previewUrl: url,
    message:
      quality.status === "ready"
        ? "Ready to send."
        : "Generated, but held for review — see the quality notes below.",
  };
}
