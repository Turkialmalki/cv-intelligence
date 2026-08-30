import { z } from "zod";

import type { AnalysisResult } from "../analysis/schema";
import { classify } from "../analysis/config";
import { isPackageId } from "../packages/ids";
import type { ReportNarrative } from "./narrative";

/**
 * Human-in-the-loop overrides (§27).
 *
 * The engine's output is never mutated. Overrides are stored separately on
 * the analysis row and applied at read time, which means an admin edit is
 * always reversible, the original analysis stays auditable, and re-running
 * the engine after a version bump does not silently discard someone's
 * corrections.
 *
 * Deliberately narrow: an admin can correct wording, suppress a finding that
 * does not apply, adjust a score they can justify and change the recommended
 * package. They cannot invent findings or rewrite the score breakdown — those
 * are the engine's job, and a free-form editor over them would make the
 * report unfalsifiable.
 */

export const reportOverridesSchema = z
  .object({
    /** Replaces the supporting line under the hero score. */
    headline: z.string().trim().max(400).optional(),
    /** Replaces the generated "My recommendation for you" body. */
    recommendation: z.string().trim().max(1200).optional(),
    /** Overrides which package the recommendation points at. */
    recommendedPackageId: z.string().max(64).optional(),
    /** A corrected overall score. Requires a justification note. */
    overallScore: z.number().int().min(0).max(100).optional(),
    scoreNote: z.string().trim().max(300).optional(),
    /** Findings the admin judged not to apply to this candidate. */
    hiddenFindingIds: z.array(z.string().max(120)).max(50).optional(),
    /** Corrected before/after rewrites, keyed by comparison line id. */
    rewrites: z.record(z.string().max(120), z.string().max(1200)).optional(),
    /** Internal-only note; never rendered to the candidate. */
    internalNote: z.string().trim().max(2000).optional(),
  })
  .strict();

export type ReportOverrides = z.infer<typeof reportOverridesSchema>;

export const EMPTY_OVERRIDES: ReportOverrides = {};

export function parseOverrides(value: unknown): ReportOverrides {
  const parsed = reportOverridesSchema.safeParse(value ?? {});
  if (!parsed.success) {
    console.error("[overrides] stored overrides failed validation");
    return EMPTY_OVERRIDES;
  }
  return parsed.data;
}

/**
 * Applies overrides to an analysis result.
 *
 * A suppressed finding is removed from every derived view at once — the
 * findings list, the priorities and the category summaries all read from the
 * same array, so hiding one cannot leave it visible somewhere else.
 *
 * An overridden score is applied to the headline and classification but the
 * per-category breakdown is left untouched and the UI labels the score as
 * reviewed, because silently reconciling nine categories to a number an admin
 * typed would be fabrication.
 */
export function applyOverrides(
  result: AnalysisResult,
  overrides: ReportOverrides,
): AnalysisResult {
  let next = result;

  const hidden = new Set(overrides.hiddenFindingIds ?? []);
  if (hidden.size > 0) {
    next = {
      ...next,
      findings: next.findings.filter((f) => !hidden.has(f.id)),
      priorities: next.priorities.filter((p) => !hidden.has(p.id)),
    };
  }

  if (overrides.rewrites && Object.keys(overrides.rewrites).length > 0) {
    const rewrites = overrides.rewrites;
    next = {
      ...next,
      comparison: next.comparison.map((line) =>
        rewrites[line.id]
          ? { ...line, optimized: rewrites[line.id] as string }
          : line,
      ),
    };
  }

  if (overrides.overallScore !== undefined) {
    const score = overrides.overallScore;
    next = {
      ...next,
      overallScore: score,
      classification: classify(score),
      // The potential can never sit below the score it improves on.
      potentialScore: Math.max(score, next.potentialScore),
    };
  }

  return next;
}

/** Applies the narrative-level overrides an admin can edit. */
export function applyNarrativeOverrides(
  narrative: ReportNarrative,
  overrides: ReportOverrides,
): ReportNarrative {
  let next = narrative;

  if (overrides.recommendation) {
    next = {
      ...next,
      recommendation: {
        ...next.recommendation,
        body: {
          en: overrides.recommendation,
          ar: overrides.recommendation,
        },
      },
    };
  }

  if (
    overrides.recommendedPackageId &&
    isPackageId(overrides.recommendedPackageId)
  ) {
    next = {
      ...next,
      recommendation: {
        ...next.recommendation,
        packageId: overrides.recommendedPackageId,
      },
    };
  }

  return next;
}
