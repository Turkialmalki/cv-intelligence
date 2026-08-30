import { z } from "zod";

import { normalizeForMatch } from "../analysis/text";

import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerIntelligence } from "./intelligence";
import { confirmedRatio, type CareerProfile } from "./profile";
import { classifyLine } from "./sources/classify";

/**
 * The quality gate.
 *
 * Nothing reaches a prospect without passing through here. The gate exists
 * because the failure mode this product cannot survive is not a dull preview
 * — it is a confident one containing a fact the person knows is false. One
 * invented metric in front of one senior prospect costs more than every
 * preview that was never sent.
 *
 * So the checks below are mechanical rather than judgemental. They do not ask
 * whether the output reads well; they ask whether each claim can be traced
 * back to a line the person actually wrote. A check that cannot be decided
 * mechanically is not a check, it is a hope.
 *
 * A failure is not a crash. The preview is still stored, still viewable by
 * the operator, and marked NEEDS_REVIEW with the reason — because a preview
 * that needs one sentence fixed is far more valuable than one that was
 * silently discarded.
 */

export const QUALITY_VERSION = "quality-1.0.0";

export const qualityIssueSchema = z.object({
  code: z.string(),
  /** `blocking` prevents publication; `warning` is shown but allows it. */
  severity: z.enum(["blocking", "warning"]),
  message: z.string(),
  /** The offending text, when there is one. */
  detail: z.string().nullable(),
});
export type QualityIssue = z.infer<typeof qualityIssueSchema>;

export const qualityReportSchema = z.object({
  status: z.enum(["ready", "needs_review"]),
  issues: z.array(qualityIssueSchema),
  /** Names of every check that ran and passed, for the operator's confidence. */
  passed: z.array(z.string()),
  version: z.string(),
});
export type QualityReport = z.infer<typeof qualityReportSchema>;

/**
 * The only words the rewriter is permitted to introduce.
 *
 * This is the entire replacement vocabulary of `rewrite.ts` — the strong verbs
 * it swaps in for weak openers — and nothing else. Any other word appearing in
 * a rewrite that was not in the original is, by definition, invented.
 *
 * That makes the containment check below exact rather than heuristic, and it
 * is what allows an optional model to touch this text at all: whatever a model
 * returns is held to the same containment rule, so it can reorder and delete
 * but cannot add.
 */
const REWRITER_VOCABULARY = new Set(
  [
    "owned", "led", "delivered", "managed", "supported", "contributed",
    "applied", "executed", "handled", "partnered", "with", "to",
    "أدرت", "قدت", "نفذت", "ساهمت", "استخدمت", "تعاونت", "مع", "في",
  ].map(normalizeForMatch),
);

/** Placeholder text that must never reach a prospect. */
const PLACEHOLDER_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\[object Object\]/i, label: "[object Object]" },
  { re: /\bundefined\b/, label: "undefined" },
  { re: /\bNaN\b/, label: "NaN" },
  { re: /\{\{[^}]*\}\}/, label: "unrendered template placeholder" },
  { re: /\[(?:add|insert|your|xx+|tbd|todo)[^\]]*\]/i, label: "editing placeholder" },
  { re: /\bLorem ipsum\b/i, label: "placeholder copy" },
  { re: /^\s*null\s*$/i, label: "null" },
];

/** Numbers, currency amounts and percentages, in canonical form. */
const NUMBER_RE = /\d+(?:[.,]\d+)?\s*%?/g;

export interface QualityInputs {
  profile: CareerProfile;
  analysis: CareerPresenceAnalysis;
  intelligence: CareerIntelligence;
  /** True when a working preview URL has been minted. */
  hasPreviewUrl: boolean;
  /** True when at least one purchasable package is configured. */
  hasOffer: boolean;
}

export function runQualityGate(inputs: QualityInputs): QualityReport {
  const { profile, intelligence } = inputs;
  const issues: QualityIssue[] = [];
  const passed: string[] = [];

  const corpus = profile.evidenceCorpus.map((line) => normalizeForMatch(line));
  const corpusText = corpus.join("\n");

  const check = (
    name: string,
    ok: boolean,
    issue: () => Omit<QualityIssue, "code">,
  ) => {
    if (ok) {
      passed.push(name);
      return;
    }
    issues.push({ code: name, ...issue() });
  };

  /* ---------------------------------------------------------------- */
  /* Role classification                                               */
  /* ---------------------------------------------------------------- */

  /*
   * The proposed positioning is the largest text on the page and the claim
   * the reader checks first, against the one dataset they know perfectly.
   * A preview once went out proposing "Al Kharj | HR & talent" — Al Kharj
   * being the governorate the prospect works in — because the parser had no
   * section headings to anchor on and read a location line as a job title.
   *
   * The generators now refuse such candidates, so this is a backstop rather
   * than the primary defence. It exists because the failure is silent and
   * expensive: nobody notices a wrong title in a queue of ready previews,
   * and the prospect who does notice concludes the whole analysis is
   * fabricated. Holding it for review costs one operator minute.
   */
  const positioningSegments = intelligence.headline.proposed
    .split(/\s*\|\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  const misclassified = positioningSegments.find((segment) => {
    const result = classifyLine(segment);
    return (
      result.classification === "location" ||
      result.classification === "section_label" ||
      result.classification === "work_arrangement" ||
      (result.classification === "skill_or_topic" && result.confidence >= 0.9)
    );
  });

  check("positioning_role_classification", misclassified === undefined, () => ({
    severity: "blocking",
    message:
      "Unreliable current role classification — the proposed positioning " +
      "contains something that is not a job title. Re-paste the profile or " +
      "correct the role before sending.",
    detail: misclassified ?? null,
  }));

  /* ---------------------------------------------------------------- */
  /* Identity                                                          */
  /* ---------------------------------------------------------------- */

  check(
    "name_confirmed",
    profile.identity.nameConfirmed || profile.identity.name === null,
    () => ({
      severity: "warning",
      message:
        "The name was derived from the profile URL rather than read from a " +
        "source. The preview will not greet them by name until it is confirmed.",
      detail: profile.identity.name,
    }),
  );

  /* ---------------------------------------------------------------- */
  /* Every fact in the profile traces to the source                    */
  /* ---------------------------------------------------------------- */

  const unsupportedEmployers = profile.experience
    .map((role) => role.organization)
    .filter((org): org is string => Boolean(org))
    .filter((org) => !corpusText.includes(normalizeForMatch(org)));

  check("employers_supported", unsupportedEmployers.length === 0, () => ({
    severity: "blocking",
    message: "An employer name appears that is not in the source material.",
    detail: unsupportedEmployers.join(", "),
  }));

  const unsupportedTitles = profile.experience
    .map((role) => role.title)
    .filter((title): title is string => Boolean(title))
    .filter((title) => !corpusText.includes(normalizeForMatch(title)));

  check("titles_supported", unsupportedTitles.length === 0, () => ({
    severity: "blocking",
    message: "A job title appears that is not in the source material.",
    detail: unsupportedTitles.join(", "),
  }));

  const unsupportedDates = profile.experience
    .filter((role) => role.rawDateText !== null)
    .filter(
      (role) => !corpusText.includes(normalizeForMatch(role.rawDateText ?? "")),
    )
    .map((role) => role.rawDateText);

  check("dates_supported", unsupportedDates.length === 0, () => ({
    severity: "warning",
    message: "A date range could not be matched back to the source text.",
    detail: unsupportedDates.filter(Boolean).join(", "),
  }));

  const unsupportedAchievements = profile.achievements
    .filter(
      (achievement) => !corpusText.includes(normalizeForMatch(achievement.text)),
    )
    .map((achievement) => achievement.text);

  check("achievements_supported", unsupportedAchievements.length === 0, () => ({
    severity: "blocking",
    message: "An achievement appears that is not in the source material.",
    detail: unsupportedAchievements[0] ?? null,
  }));

  /* ---------------------------------------------------------------- */
  /* The proposed headline                                             */
  /* ---------------------------------------------------------------- */

  const unsupportedComponents = intelligence.headline.components.filter(
    (component) => !corpusText.includes(normalizeForMatch(component.evidence)),
  );

  check("headline_evidence_supported", unsupportedComponents.length === 0, () => ({
    severity: "blocking",
    message:
      "Part of the proposed headline is not supported by anything in the " +
      "source — a level, domain or specialism that was never stated.",
    detail: unsupportedComponents
      .map((component) => `${component.kind}: ${component.text}`)
      .join(", "),
  }));

  // A level claim is held to a stricter standard than the rest: it is the one
  // component a reader will check first, and the one most damaging to get
  // wrong.
  const levelComponent = intelligence.headline.components.find(
    (component) => component.kind === "level",
  );
  check(
    "headline_level_earned",
    !levelComponent ||
      corpusText.includes(normalizeForMatch(levelComponent.text)),
    () => ({
      severity: "blocking",
      message:
        "The proposed headline claims a seniority level the person has never " +
        "held under that name.",
      detail: levelComponent?.text ?? null,
    }),
  );

  check(
    "headline_not_empty",
    intelligence.headline.proposed.trim().length >= 3 &&
      intelligence.headline.proposed.trim() !== "—",
    () => ({
      severity: "blocking",
      message: "No usable headline could be built from the available evidence.",
      detail: null,
    }),
  );

  /* ---------------------------------------------------------------- */
  /* The before → after                                                */
  /* ---------------------------------------------------------------- */

  const transformation = intelligence.transformation;

  if (transformation) {
    check(
      "before_is_verbatim",
      corpusText.includes(normalizeForMatch(transformation.current)),
      () => ({
        severity: "blocking",
        message:
          "The “before” text is not a verbatim line from the source. Showing " +
          "someone a rewrite of words they did not write is indefensible.",
        detail: transformation.current,
      }),
    );

    // No number in the rewrite that was not in the original.
    const originalNumbers = new Set(
      (normalizeForMatch(transformation.current).match(NUMBER_RE) ?? []).map(
        (value) => value.replace(/\s+/g, ""),
      ),
    );
    const inventedNumbers = (
      normalizeForMatch(transformation.proposed).match(NUMBER_RE) ?? []
    )
      .map((value) => value.replace(/\s+/g, ""))
      .filter((value) => !originalNumbers.has(value));

    check("no_invented_metrics", inventedNumbers.length === 0, () => ({
      severity: "blocking",
      message:
        "The rewrite contains a figure that does not appear in the original. " +
        "This is the one thing the product may never do.",
      detail: inventedNumbers.join(", "),
    }));

    // No word in the rewrite that was neither in the original nor part of the
    // rewriter's fixed replacement vocabulary. This is what makes "no invented
    // technologies, employers or responsibilities" a mechanical guarantee
    // rather than an aspiration — and it holds for a model-assisted rewrite
    // exactly as it holds for the deterministic one.
    const invented = introducedWords(
      transformation.current,
      transformation.proposed,
    );

    check("no_invented_content", invented.length === 0, () => ({
      severity: "blocking",
      message:
        "The rewrite introduces words that were not in the original — a " +
        "technology, responsibility or claim that came from nowhere.",
      detail: invented.join(", "),
    }));

    check(
      "transformation_is_material",
      normalizeForMatch(transformation.proposed) !==
        normalizeForMatch(transformation.current) ||
        transformation.opportunity !== null,
      () => ({
        severity: "warning",
        message:
          "The chosen transformation barely changes the original, so it will " +
          "not demonstrate much.",
        detail: null,
      }),
    );
  } else {
    check("transformation_present", false, () => ({
      severity: "warning",
      message:
        "No before/after could be produced — there was not enough described " +
        "work to rewrite. The preview will be noticeably thinner.",
      detail: null,
    }));
  }

  /* ---------------------------------------------------------------- */
  /* Placeholders and rendering failures                               */
  /* ---------------------------------------------------------------- */

  const renderedText = [
    intelligence.strongestAdvantage.en,
    intelligence.strongestAdvantage.ar,
    intelligence.biggestProblem.en,
    intelligence.biggestProblem.ar,
    intelligence.highestValueOpportunity.en,
    intelligence.highestValueOpportunity.ar,
    intelligence.headline.proposed,
    intelligence.headline.rationale,
    intelligence.portfolio.tagline ?? "",
    transformation?.proposed ?? "",
    ...intelligence.lockedOpportunities.map((entry) => entry.label),
  ].join("\n");

  const placeholder = PLACEHOLDER_PATTERNS.find((pattern) =>
    pattern.re.test(renderedText),
  );

  check("no_placeholder_content", placeholder === undefined, () => ({
    severity: "blocking",
    message: "Placeholder or unrendered content would be visible on the preview.",
    detail: placeholder?.label ?? null,
  }));

  /* ---------------------------------------------------------------- */
  /* Enough substance to be worth sending                              */
  /* ---------------------------------------------------------------- */

  const describedRoles = profile.experience.filter(
    (role) => role.bullets.length > 0,
  ).length;

  check("profile_has_substance", describedRoles >= 1 || profile.skills.length >= 5, () => ({
    severity: "blocking",
    message:
      "The profile carries too little detail to produce a preview worth " +
      "sending. Paste more of the profile, or attach a CV.",
    detail: null,
  }));

  check("evidence_mostly_confirmed", confirmedRatio(profile) >= 0.5, () => ({
    severity: "warning",
    message:
      "Most of this profile is inferred rather than stated. The analysis is " +
      "weaker than it looks.",
    detail: `${Math.round(confirmedRatio(profile) * 100)}% confirmed`,
  }));

  /* ---------------------------------------------------------------- */
  /* The funnel actually works                                         */
  /* ---------------------------------------------------------------- */

  check("preview_url_exists", inputs.hasPreviewUrl, () => ({
    severity: "blocking",
    message: "No preview URL was minted, so there is nothing to send.",
    detail: null,
  }));

  check("offer_available", inputs.hasOffer, () => ({
    severity: "warning",
    message:
      "No purchasable package is configured, so the preview has no call to " +
      "action. Set prices in the service_packages table.",
    detail: null,
  }));

  const blocking = issues.filter((issue) => issue.severity === "blocking");

  return qualityReportSchema.parse({
    status: blocking.length === 0 ? "ready" : "needs_review",
    issues,
    passed,
    version: QUALITY_VERSION,
  });
}

/**
 * Words present in the rewrite but not in the original.
 *
 * Short tokens and pure punctuation are ignored — a rewrite legitimately
 * adjusts articles and connectives — and the rewriter's own replacement verbs
 * are allowed through. Everything else is, by construction, something that
 * was not there before.
 */
export function introducedWords(original: string, rewritten: string): string[] {
  const tokenise = (text: string) =>
    normalizeForMatch(text)
      .split(/[^a-z0-9؀-ۿ%+#.]+/)
      .map((token) => token.replace(/^[.]+|[.]+$/g, ""))
      .filter((token) => token.length >= 3);

  const source = new Set(tokenise(original));

  return [...new Set(tokenise(rewritten))].filter(
    (token) => !source.has(token) && !REWRITER_VOCABULARY.has(token),
  );
}
