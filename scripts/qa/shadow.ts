/**
 * Shadow recommendation policies — CALIBRATION ONLY.
 *
 * Nothing here runs in production. `buildRecommendation` is untouched; these
 * policies exist so alternatives can be measured against real CVs before any
 * decision is made about changing the live rule.
 *
 * The taxonomy below is the load-bearing part. The current production rule
 * keys off `severity`, and severity in this engine answers "how much does
 * this cost the score", which is not the same question as "does this document
 * need a human to rewrite it". A missing Education *heading* and an
 * unreadable experience section are both `critical`, and only one of them is
 * a reason to sell a rebuild.
 */

import type { AnalysisResult, Finding } from "../../src/lib/analysis/schema";
import type { PackageId } from "../../src/lib/packages/ids";

/**
 * How much a finding actually implies about the work required.
 *
 *   FUNDAMENTAL — the document does not function. A recruiter or an ATS
 *                 cannot use it today. Always implies a rebuild.
 *   MATERIAL    — a real defect spanning the document, needing judgement or
 *                 sustained rewriting rather than one edit.
 *   MODERATE    — a genuine gap the candidate can close themselves from a
 *                 report: add a heading, add figures, list more skills.
 *   OPTIONAL    — best practice. Its absence is not a defect.
 */
export type Weight = "FUNDAMENTAL" | "MATERIAL" | "MODERATE" | "OPTIONAL";

export const FINDING_WEIGHT: Record<string, Weight> = {
  // -- The document cannot be read or used -------------------------------
  "ats.image_based": "FUNDAMENTAL",
  "ats.unreadable": "FUNDAMENTAL",
  "ats.too_short": "FUNDAMENTAL",
  "ats.no_recognizable_sections": "FUNDAMENTAL",
  "ats.content_disassociated": "FUNDAMENTAL",
  "contact.missing_email": "FUNDAMENTAL",
  "experience.no_history": "FUNDAMENTAL",
  "experience.unparseable": "FUNDAMENTAL",
  "structure.missing_experience": "FUNDAMENTAL",
  "achievement.no_content": "FUNDAMENTAL",

  // -- Real, document-wide, needs sustained rewriting --------------------
  "experience.roles_without_detail": "MATERIAL",
  "experience.employer_unclear": "MATERIAL",
  "experience.missing_dates": "MATERIAL",
  "achievement.weak_openers": "MATERIAL",
  "achievement.too_few_bullets": "MATERIAL",
  "keywords.no_recognized_terms": "MATERIAL",
  "ats.tables_detected": "MATERIAL",
  "readability.wall_of_text": "MATERIAL",

  // -- Genuine gaps the candidate can close from a report ----------------
  "achievement.no_measurable_results": "MODERATE",
  "achievement.few_measurable_results": "MODERATE",
  "structure.missing_education": "MODERATE",
  "structure.missing_skills": "MODERATE",
  "skills.missing": "MODERATE",
  "skills.too_few": "MODERATE",
  "structure.empty_education": "MODERATE",
  "structure.empty_skills": "MODERATE",
  "structure.empty_experience": "MATERIAL",
  "contact.missing_phone": "MODERATE",
  "contact.name_not_prominent": "MODERATE",
  "readability.too_sparse": "MODERATE",
  "keywords.terms_not_in_experience": "MODERATE",
  "structure.thin_summary": "MODERATE",

  // -- Best practice ------------------------------------------------------
  "structure.missing_summary": "OPTIONAL",
  "structure.missing_certifications": "OPTIONAL",
  "structure.missing_projects": "OPTIONAL",
  "structure.missing_languages": "OPTIONAL",
  "structure.empty_languages": "OPTIONAL",
  "structure.bloated_summary": "OPTIONAL",
};

/** Unknown ids default to MODERATE so a new finding cannot silently upsell. */
export function weightOf(finding: Finding): Weight {
  return FINDING_WEIGHT[finding.id] ?? "MODERATE";
}

export function countByWeight(result: AnalysisResult): Record<Weight, number> {
  const counts: Record<Weight, number> = {
    FUNDAMENTAL: 0,
    MATERIAL: 0,
    MODERATE: 0,
    OPTIONAL: 0,
  };
  for (const finding of result.findings) {
    if (finding.severity === "positive") continue;
    counts[weightOf(finding)] += 1;
  }
  return counts;
}

/* -------------------------------------------------------------------------- */
/* Rewrite-need signals                                                       */
/* -------------------------------------------------------------------------- */

function categoryPct(result: AnalysisResult, category: string): number {
  return result.categories.find((c) => c.category === category)?.percentage ?? 0;
}

export interface RewriteSignals {
  /** The document's own shape defeats a reader or a parser. */
  structural: boolean;
  /** Roles exist but carry no usable description. */
  contentGap: boolean;
  /** The bullets are duty-listing and need rewriting one by one. */
  proseRewrite: boolean;
  /** How the candidate is positioned, not what they wrote. */
  weakPositioning: boolean;
}

export function rewriteSignals(result: AnalysisResult): RewriteSignals {
  const has = (id: string) => result.findings.some((f) => f.id === id);

  return {
    structural:
      categoryPct(result, "ats_parseability") < 60 ||
      categoryPct(result, "structure") < 45 ||
      has("ats.content_disassociated") ||
      has("ats.no_recognizable_sections") ||
      has("experience.unparseable"),
    contentGap:
      has("experience.roles_without_detail") ||
      has("achievement.no_content") ||
      has("achievement.too_few_bullets") ||
      has("structure.empty_experience"),
    proseRewrite:
      has("achievement.weak_openers") ||
      categoryPct(result, "achievement_strength") < 45,
    weakPositioning:
      categoryPct(result, "professional_impact") < 50 ||
      has("keywords.no_recognized_terms"),
  };
}

/* -------------------------------------------------------------------------- */
/* Policies                                                                   */
/* -------------------------------------------------------------------------- */

export interface PolicyOutcome {
  packageId: PackageId;
  reason: string;
}

/** POLICY A — production, reproduced here so the comparison is like-for-like. */
export function policyA(result: AnalysisResult): PolicyOutcome {
  const criticals = result.findings.filter((f) => f.severity === "critical").length;
  const highs = result.findings.filter((f) => f.severity === "high").length;
  const structural =
    categoryPct(result, "ats_parseability") < 60 ||
    categoryPct(result, "structure") < 55;

  if (result.overallScore >= 80 && criticals === 0 && highs <= 1) {
    return { packageId: "intelligence_review", reason: "score>=80, no criticals, <=1 high" };
  }
  if (result.overallScore < 55 || criticals >= 2 || structural) {
    return { packageId: "full_transformation", reason: "score<55 or >=2 criticals or structural" };
  }
  return { packageId: "full_transformation", reason: "fall-through" };
}

/**
 * POLICY B — severity replaced by consequence.
 *
 * Same shape as production, but gated on what a finding implies rather than
 * on what it costs the score. A CV with no fundamental defects and at most a
 * couple of material ones is a document the candidate can act on themselves.
 */
export function policyB(result: AnalysisResult): PolicyOutcome {
  const counts = countByWeight(result);

  if (counts.FUNDAMENTAL > 0) {
    return { packageId: "full_transformation", reason: `${counts.FUNDAMENTAL} fundamental defect(s)` };
  }
  if (result.overallScore >= 75 && counts.MATERIAL <= 2) {
    return {
      packageId: "intelligence_review",
      reason: `score ${result.overallScore}>=75, no fundamentals, ${counts.MATERIAL} material`,
    };
  }
  return {
    packageId: "full_transformation",
    reason: `score ${result.overallScore} with ${counts.MATERIAL} material finding(s)`,
  };
}

/**
 * POLICY C — sell the rebuild only when there is something to rebuild.
 *
 * Ignores the score as a gate entirely and asks the commercial question
 * directly: is there work here that a person has to do for the candidate?
 * Structure, missing content, and bullets that need rewriting are that work.
 * A missing heading and absent figures are not — those are a report's job.
 */
export function policyC(result: AnalysisResult): PolicyOutcome {
  const signals = rewriteSignals(result);
  const counts = countByWeight(result);
  const reasons: string[] = [];

  if (counts.FUNDAMENTAL > 0) reasons.push(`${counts.FUNDAMENTAL} fundamental`);
  if (signals.structural) reasons.push("structural");
  if (signals.contentGap) reasons.push("content gap");
  if (signals.proseRewrite) reasons.push("bullets need rewriting");

  if (reasons.length > 0) {
    return { packageId: "full_transformation", reason: reasons.join(" + ") };
  }
  return {
    packageId: "intelligence_review",
    reason: "no structural, content or rewriting need detected",
  };
}

/**
 * POLICY D — C, plus a guard on accumulated material defects.
 *
 * Policy C asks only "is there rewriting work here", which is the right
 * question but blind to volume: a CV with no single disqualifying signal can
 * still carry several material defects at once, and at some point the sum of
 * them is a rebuild. This is C with that one addition.
 */
export function policyD(result: AnalysisResult): PolicyOutcome {
  const counts = countByWeight(result);
  const base = policyC(result);
  if (base.packageId === "full_transformation") return base;
  if (counts.MATERIAL >= 3) {
    return {
      packageId: "full_transformation",
      reason: `${counts.MATERIAL} material findings accumulate into a rebuild`,
    };
  }
  return base;
}

/**
 * Career Presence is deliberately never returned by any policy.
 *
 * Nothing in a CV can evidence that someone's LinkedIn, personal brand or
 * broader positioning needs work — that information is not in the document.
 * Assigning the 599 tier from CV signals alone would mean inferring a need
 * from evidence that cannot support it, which is the same mistake as
 * recommending a rebuild because a heading is missing. It belongs to the
 * admin, who has seen the candidate's LinkedIn, not to the engine.
 */
export const CAREER_PRESENCE_NOTE =
  "not assignable from CV content — requires admin judgement";
