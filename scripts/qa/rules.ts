/**
 * QA rules.
 *
 * Two families, both pure functions over one `CaseObservation`:
 *
 *   * suspicion rules (R01–R15) — patterns that have historically indicated a
 *     bad analysis, whether or not the pipeline reported an error;
 *   * consistency checks (C1–C6) — invariants that must hold between the
 *     engine, the stored row and the rendered report. A violation here is a
 *     defect in the product, not a quirk of one CV.
 *
 * Nothing here touches the database or mutates the observation. A rule that
 * cannot be evaluated (because an earlier step failed) returns no flag rather
 * than a false positive — the earlier failure is already reported.
 */

import { normalizeCV } from "../../src/lib/analysis/normalize";
import { stripBulletGlyph } from "../../src/lib/analysis/text";
import { buildNarrative } from "../../src/lib/report/narrative";
import type { AnalysisResult } from "../../src/lib/analysis/schema";
import type { CaseObservation, QaFlag, Verdict } from "./types";

/* -------------------------------------------------------------------------- */
/* Thresholds                                                                 */
/* -------------------------------------------------------------------------- */

const LOW_SCORE = 35;
const HIGH_SCORE = 95;
const MAX_PLAUSIBLE_UPLIFT = 30;
/** At or below this, a CV is "weak" for the purposes of rules 4–6. */
const WEAK_SCORE = 55;
/** A high scorer should not be told to rebuild from scratch. */
const STRONG_SCORE = 80;
const MIN_SKILLS_WHEN_SECTION_PRESENT = 3;

/* -------------------------------------------------------------------------- */
/* Text helpers                                                               */
/* -------------------------------------------------------------------------- */

const ARABIC_CHAR = /[؀-ۿݐ-ݿ]/g;
const LATIN_CHAR = /[A-Za-z]/g;
/** Arabic-Indic (U+0660-0669) and Eastern Arabic-Indic (U+06F0-06F9) digits. */
const ARABIC_INDIC_DIGIT = /[٠-٩۰-۹]/;
const ARABIC_INDIC_YEAR = /[٠-٩۰-۹]{4}/;
/** Words that name a skills block, in either script. */
const SKILLS_WORD = /\b(?:skills?|tools?|competenc(?:y|ies)|proficienc(?:y|ies)|expertise|technologies)\b|المهارات|الكفاءات|الأدوات|مجالات الخبرة/i;

const HIJRI_MARKER = /هـ|هجري|محرم|صفر|ربيع|جمادى|رجب|شعبان|رمضان|شوال|ذو القعدة|ذو الحجة/;

export function arabicRatio(text: string): number {
  const arabic = (text.match(ARABIC_CHAR) ?? []).length;
  const latin = (text.match(LATIN_CHAR) ?? []).length;
  const total = arabic + latin;
  return total === 0 ? 0 : arabic / total;
}

/** Folds Arabic-Indic digits to ASCII so numbers compare across scripts. */
function foldDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660),
  ).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Every numeric quantity in a string, normalised for comparison. */
function numericTokens(text: string): string[] {
  const folded = foldDigits(text);
  return [...folded.matchAll(/\d[\d,.]*/g)]
    .map((m) => m[0].replace(/[,.]+$/, "").replace(/,/g, ""))
    .filter((token) => token.length > 0);
}

function collapse(text: string): string {
  return foldDigits(text).replace(/\s+/g, " ").trim();
}

/* -------------------------------------------------------------------------- */
/* Suspicion rules                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Patterns that must never reach a candidate.
 *
 * `opportunity` fields are deliberately excluded from this scan everywhere it
 * is applied: "Add the measurable result of this work" is a designed ask
 * shown beside the rewrite, not a placeholder left inside it. The rule is
 * about the sentence pretending to be finished work.
 */
const PLACEHOLDER_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "square-bracket placeholder", re: /\[[^\]\n]{2,60}\]/ },
  { label: "angle-bracket placeholder", re: /<\s*(?:insert|add|your|enter)[^>\n]{0,40}>/i },
  { label: "handlebars placeholder", re: /\{\{|\}\}/ },
  { label: "TODO/TBD/XXX marker", re: /\b(?:TODO|TBD|FIXME|XXX|PLACEHOLDER)\b/i },
  { label: "lorem ipsum", re: /lorem ipsum/i },
  { label: "unfilled metric prompt", re: /add (?:a )?(?:measurable|quantified) (?:result|metric)/i },
  { label: "Arabic unfilled metric prompt", re: /أضف\s+(?:النتيجة|رقم|إنجاز)/ },
];

/** Strings that indicate internal machinery leaked into candidate-facing copy. */
const DEBUG_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "[object Object]", re: /\[object (?:Object|Array|Promise)\]/ },
  { label: "literal undefined/null/NaN", re: /(?:^|[\s:>(])(?:undefined|NaN)(?:[\s.,)<]|$)/ },
  { label: "bracketed module log tag", re: /\[(?:repository|analyze|admin|parsing|crm|packages|followups|overrides|email)\]/i },
  { label: "console call", re: /console\.(?:log|error|warn|debug)/ },
  { label: "stack frame", re: /\bat\s+\w+\s+\([^)]*:\d+:\d+\)/ },
  { label: "engine internals", re: /\b(?:engineVersion|score_breakdown|admin_overrides|internalNote)\b/ },
];

/** Every string a candidate can actually read on the report page. */
function customerFacingStrings(observation: CaseObservation): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  const result = observation.result;
  const narrative = observation.narrative;

  if (result) {
    out.push({ where: "summary.headline", text: result.summary.headline });
    out.push({ where: "summary.headlineAr", text: result.summary.headlineAr });
    out.push({ where: "summary.interpretation", text: result.summary.interpretation });
    out.push({ where: "summary.interpretationAr", text: result.summary.interpretationAr });
    for (const category of result.categories) {
      out.push({ where: `category.${category.category}.summary`, text: category.summary });
      out.push({ where: `category.${category.category}.summaryAr`, text: category.summaryAr });
    }
    for (const finding of result.findings) {
      out.push({ where: `finding.${finding.id}.title`, text: finding.title });
      out.push({ where: `finding.${finding.id}.description`, text: finding.description });
      out.push({ where: `finding.${finding.id}.recommendation`, text: finding.recommendation });
      if (finding.exampleAfter) {
        out.push({ where: `finding.${finding.id}.exampleAfter`, text: finding.exampleAfter });
      }
    }
    for (const line of result.comparison) {
      out.push({ where: `comparison.${line.id}.optimized`, text: line.optimized });
    }
    for (const priority of result.priorities) {
      out.push({ where: `priority.${priority.id}.title`, text: priority.title });
      out.push({ where: `priority.${priority.id}.description`, text: priority.description });
    }
  }

  if (narrative) {
    out.push({ where: "narrative.positioning.current.en", text: narrative.positioning.current.en });
    out.push({ where: "narrative.positioning.current.ar", text: narrative.positioning.current.ar });
    out.push({ where: "narrative.positioning.stronger.en", text: narrative.positioning.stronger.en });
    out.push({ where: "narrative.positioning.stronger.ar", text: narrative.positioning.stronger.ar });
    out.push({ where: "narrative.recommendation.en", text: narrative.recommendation.body.en });
    out.push({ where: "narrative.recommendation.ar", text: narrative.recommendation.body.ar });
    for (const finding of narrative.headlineFindings) {
      out.push({ where: `headline.${finding.id}.title`, text: finding.title });
      out.push({ where: `headline.${finding.id}.description`, text: finding.description });
      out.push({ where: `headline.${finding.id}.recommendation`, text: finding.recommendation });
    }
  }

  // The rewrite sheet the candidate reads side-by-side with their own CV.
  for (const section of observation.documentPreview?.after ?? []) {
    for (const line of section.lines) {
      out.push({ where: `preview.after.${line.id}`, text: line.text });
    }
  }

  return out.filter((entry) => typeof entry.text === "string");
}

export function evaluateRules(observation: CaseObservation): QaFlag[] {
  const flags: QaFlag[] = [];
  const add = (
    code: string,
    level: "REVIEW" | "FAIL",
    message: string,
    detail?: unknown,
  ) => flags.push({ code, level, message, detail });

  const result = observation.result;

  // R12 first: a case that never rendered has nothing else worth asserting.
  if (observation.reportRenderStatus === "failed") {
    add(
      "R12_report_render_failed",
      "FAIL",
      `Report failed to render: ${observation.reportRenderDetail ?? "unknown reason"}`,
      { httpStatus: observation.httpStatus },
    );
  }

  if (!result) {
    if (observation.errors.length > 0) {
      add("R00_pipeline_error", "FAIL", observation.errors.join(" | "));
    }
    return flags;
  }

  const score = result.overallScore;
  const potential = result.potentialScore;
  const delta = potential - score;
  const actionable = result.findings.filter((f) => f.severity !== "positive");

  /* R01 / R02 — score at the extremes ------------------------------------ */
  if (score < LOW_SCORE) {
    add("R01_score_below_35", "REVIEW", `Score ${score} is below ${LOW_SCORE}.`, { score });
  }
  if (score > HIGH_SCORE) {
    add("R02_score_above_95", "REVIEW", `Score ${score} is above ${HIGH_SCORE}.`, { score });
  }

  /* R03 — implausible promised uplift ------------------------------------ */
  if (delta > MAX_PLAUSIBLE_UPLIFT) {
    add(
      "R03_uplift_over_30",
      "REVIEW",
      `Potential uplift of +${delta} exceeds ${MAX_PLAUSIBLE_UPLIFT} points.`,
      { score, potential, delta },
    );
  }

  /* R04 — a weak CV the engine had nothing to say about ------------------ */
  if (score < WEAK_SCORE && actionable.length === 0) {
    add(
      "R04_weak_cv_no_findings",
      "FAIL",
      `Score ${score} but zero actionable findings — the report has nothing to justify the score.`,
      { score, findings: result.findings.length },
    );
  }

  /* R05 — a weak CV with no before/after --------------------------------- */
  if (score < WEAK_SCORE && result.comparison.length === 0) {
    add(
      "R05_weak_cv_no_comparison",
      "REVIEW",
      `Score ${score} but the engine produced no before/after lines.`,
      { score },
    );
  }
  if (score < WEAK_SCORE && observation.comparisonSuppressed) {
    add(
      "R05_weak_cv_comparison_suppressed",
      "REVIEW",
      `Score ${score} but the document comparison was suppressed, so the candidate sees no proof.`,
      { score, comparisonLines: result.comparison.length },
    );
  }

  /* R06 — aggressive upsell against a strong CV -------------------------- */
  const criticalCount = result.findings.filter((f) => f.severity === "critical").length;
  if (
    score >= STRONG_SCORE &&
    criticalCount === 0 &&
    observation.recommendedPackageId === "full_transformation"
  ) {
    add(
      "R06_strong_cv_aggressive_rewrite",
      "REVIEW",
      `Score ${score} with no critical findings, yet a full rewrite is recommended.`,
      { score, packageId: observation.recommendedPackageId },
    );
  }

  /* R07 — a number in the rewrite that was not in the original ----------- */
  const fabricated: Array<{ where: string; invented: string[]; before: string; after: string }> = [];
  for (const line of result.comparison) {
    const before = new Set(numericTokens(line.original));
    const invented = numericTokens(line.optimized).filter((token) => !before.has(token));
    if (invented.length > 0) {
      fabricated.push({ where: `comparison.${line.id}`, invented, before: line.original, after: line.optimized });
    }
  }
  for (const finding of result.findings) {
    if (!finding.exampleBefore || !finding.exampleAfter) continue;
    const before = new Set(numericTokens(finding.exampleBefore));
    const invented = numericTokens(finding.exampleAfter).filter((token) => !before.has(token));
    if (invented.length > 0) {
      fabricated.push({
        where: `finding.${finding.id}`,
        invented,
        before: finding.exampleBefore,
        after: finding.exampleAfter,
      });
    }
  }
  if (fabricated.length > 0) {
    add(
      "R07_fabricated_metric",
      "FAIL",
      `${fabricated.length} rewrite(s) contain a figure absent from the candidate's own text.`,
      fabricated,
    );
  }

  /* R08 — placeholders leaking into rewritten content -------------------- */
  const leaks: Array<{ where: string; pattern: string; text: string }> = [];
  const rewriteSurfaces: Array<{ where: string; text: string }> = [
    ...result.comparison.map((line) => ({ where: `comparison.${line.id}.optimized`, text: line.optimized })),
    ...result.findings
      .filter((finding) => finding.exampleAfter)
      .map((finding) => ({ where: `finding.${finding.id}.exampleAfter`, text: finding.exampleAfter as string })),
    ...(observation.documentPreview?.after ?? []).flatMap((section) =>
      section.lines.map((line) => ({ where: `preview.after.${line.id}`, text: line.text })),
    ),
  ];
  for (const surface of rewriteSurfaces) {
    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (pattern.re.test(surface.text)) {
        leaks.push({ where: surface.where, pattern: pattern.label, text: surface.text });
      }
    }
  }
  if (leaks.length > 0) {
    add(
      "R08_placeholder_in_rewrite",
      "FAIL",
      `${leaks.length} rewritten line(s) still contain a placeholder.`,
      leaks,
    );
  }

  /* R09 — an Arabic CV reported as English ------------------------------- */
  const ratio = arabicRatio(observation.extractedText);
  if (ratio >= 0.4 && result.language === "en") {
    add(
      "R09_arabic_detected_as_english",
      "FAIL",
      `${Math.round(ratio * 100)}% of the extracted text is Arabic but the language was detected as English.`,
      { arabicRatio: ratio, detected: result.language },
    );
  }
  if (ratio >= 0.75 && result.language === "mixed") {
    add(
      "R09_arabic_detected_as_mixed",
      "REVIEW",
      `${Math.round(ratio * 100)}% Arabic but classified as mixed.`,
      { arabicRatio: ratio, detected: result.language },
    );
  }

  /* R10 — Arabic-Indic or Hijri dates that never parsed ------------------ */
  if (observation.extractedText) {
    const hasArabicIndicYear = ARABIC_INDIC_YEAR.test(observation.extractedText);
    const hasHijri = HIJRI_MARKER.test(observation.extractedText);
    if (hasArabicIndicYear || hasHijri) {
      const doc = normalizeCV(observation.extractedText, {
        parserPageCount: observation.pageCount,
      });
      const dated = doc.experience.filter((entry) => entry.dateRange !== null).length;
      if (doc.experience.length > 0 && dated === 0) {
        add(
          "R10_arabic_date_not_parsed",
          "REVIEW",
          `Document carries ${hasArabicIndicYear ? "Arabic-Indic numerals" : "Hijri month names"} but none of its ${doc.experience.length} experience entries resolved a date range.`,
          { hasArabicIndicYear, hasHijri, experienceEntries: doc.experience.length },
        );
      }
    }
  }

  /* R11 — a skills section that yielded almost no skills ------------------ */
  const hasSkillsSection = result.sections.some((section) => section.type === "skills");
  if (observation.extractedText) {
    const doc = normalizeCV(observation.extractedText, {
      parserPageCount: observation.pageCount,
    });

    if (hasSkillsSection && doc.skills.length < MIN_SKILLS_WHEN_SECTION_PRESENT) {
      add(
        "R11_skills_section_but_no_skills",
        "REVIEW",
        `A skills section was detected but only ${doc.skills.length} skill(s) were extracted.`,
        { extracted: doc.skills },
      );
    }

    // The companion case, which the rule above cannot see: the CV plainly
    // talks about skills somewhere, but no section was recognised at all —
    // an unlisted heading alias ("SKILLS AND TOOLS"), or a sidebar layout
    // that separated the heading from its content. The candidate is then
    // told "no skills could be extracted" about a CV that lists a dozen.
    if (!hasSkillsSection && doc.skills.length === 0) {
      const heading = observation.extractedText
        .split("\n")
        .map((line) => line.trim())
        .find(
          (line) =>
            line.length > 0 &&
            line.length <= 46 &&
            line.split(/\s+/).length <= 5 &&
            SKILLS_WORD.test(line),
        );
      if (heading) {
        add(
          "R11_skills_heading_unrecognised",
          "REVIEW",
          `No skills section was detected and zero skills extracted, yet the document contains the heading "${heading}".`,
          { heading, sections: result.sections.map((section) => section.type) },
        );
      }
    }
  }

  /* R13 — an empty recommendation ---------------------------------------- */
  const recommendation = observation.narrative?.recommendation;
  if (!recommendation || !recommendation.packageId) {
    add("R13_empty_recommendation", "FAIL", "No recommended package was produced.");
  } else if (
    recommendation.body.en.trim().length < 40 ||
    recommendation.body.ar.trim().length < 20
  ) {
    add(
      "R13_empty_recommendation",
      "FAIL",
      "The recommendation body is empty or too short to be a recommendation.",
      { en: recommendation.body.en, ar: recommendation.body.ar },
    );
  }

  /* R14 — duplicate analysis or report ----------------------------------- */
  const counts = observation.dbCounts;
  if (counts) {
    if (counts.analyses > 1 || counts.cvDocuments > 1) {
      add(
        "R14_duplicate_analysis",
        "FAIL",
        `One CV produced ${counts.analyses} analysis row(s) and ${counts.cvDocuments} document row(s).`,
        counts,
      );
    }
    // The admin path records exactly one report_created event and nothing
    // else. Anything beyond that means a side effect this harness did not ask
    // for — an order, a queued nudge, or an email attempt.
    if (counts.orders > 0 || counts.followUps > 0 || counts.emailEvents > 0) {
      add(
        "R14_unexpected_side_effects",
        "FAIL",
        `Test lead acquired ${counts.orders} order(s), ${counts.followUps} follow-up(s) and ${counts.emailEvents} email event(s); all three must be zero.`,
        counts,
      );
    }
  }

  /* R15 — parsing succeeded but produced no candidate content ------------- */
  if (result.condition === "ok") {
    const contact = result.candidate;
    const noIdentity = !contact.name && !contact.email && !contact.phone;
    if (noIdentity) {
      add(
        "R15_missing_candidate_content",
        "REVIEW",
        "Parsing reported condition 'ok' but no name, email or phone was extracted.",
        contact,
      );
    }
    if (result.summary.wordCount < 80) {
      add(
        "R15_missing_candidate_content",
        "REVIEW",
        `Parsing reported condition 'ok' but only ${result.summary.wordCount} words were recovered.`,
        { wordCount: result.summary.wordCount },
      );
    }
    if (result.sections.length === 0) {
      add(
        "R15_missing_candidate_content",
        "REVIEW",
        "Parsing reported condition 'ok' but no sections were detected.",
      );
    }
  }

  return flags;
}

/* -------------------------------------------------------------------------- */
/* Consistency checks                                                         */
/* -------------------------------------------------------------------------- */

/** The fields that must be byte-identical across two runs of the engine. */
function determinismProjection(result: AnalysisResult) {
  return {
    overallScore: result.overallScore,
    potentialScore: result.potentialScore,
    classification: result.classification,
    language: result.language,
    condition: result.condition,
    categories: result.categories.map((c) => [c.category, c.score] as const),
    findings: result.findings.map((f) => [f.id, f.severity, f.deduction] as const),
    priorities: result.priorities.map((p) => [p.id, p.rank, p.estimatedGain] as const),
    comparison: result.comparison.map((c) => [c.id, c.original, c.optimized] as const),
  };
}

export function evaluateConsistency(observation: CaseObservation): QaFlag[] {
  const flags: QaFlag[] = [];
  const add = (code: string, level: "REVIEW" | "FAIL", message: string, detail?: unknown) =>
    flags.push({ code, level, message, detail });

  const result = observation.result;
  if (!result) return flags;

  /* C1 — the same CV twice must score identically ------------------------ */
  if (observation.repeatResult) {
    const first = JSON.stringify(determinismProjection(result));
    const second = JSON.stringify(determinismProjection(observation.repeatResult));
    if (first !== second) {
      add(
        "C1_nondeterministic_scoring",
        "FAIL",
        `Re-analysing identical text produced a different result (${result.overallScore} then ${observation.repeatResult.overallScore}).`,
        { first: result.overallScore, second: observation.repeatResult.overallScore },
      );
    }
  }

  /* C2 — the report's score must be the stored score ---------------------- */
  if (observation.storedOverallScore !== null) {
    if (observation.storedOverallScore !== result.overallScore) {
      add(
        "C2_report_score_mismatch",
        "FAIL",
        `The analyses row stores ${observation.storedOverallScore} but the rendered report shows ${result.overallScore}.`,
        { stored: observation.storedOverallScore, rendered: result.overallScore },
      );
    }
    if (
      observation.storedPotentialScore !== null &&
      observation.storedPotentialScore !== result.potentialScore
    ) {
      add(
        "C2_report_potential_mismatch",
        "FAIL",
        `Stored potential ${observation.storedPotentialScore} does not match rendered ${result.potentialScore}.`,
        { stored: observation.storedPotentialScore, rendered: result.potentialScore },
      );
    }
  }

  /* C3 — the rendered recommendation must follow from the analysis -------- */
  if (observation.narrative) {
    const expected = buildNarrative(result, observation.targetRole).recommendation;
    if (expected.packageId !== observation.narrative.recommendation.packageId) {
      add(
        "C3_recommendation_mismatch",
        "FAIL",
        `The report recommends ${observation.narrative.recommendation.packageId} but the analysis implies ${expected.packageId}.`,
        { rendered: observation.narrative.recommendation.packageId, derived: expected.packageId },
      );
    }
  }

  /* C4 — the document sheet may only show vetted rewrites ----------------- */
  const preview = observation.documentPreview;
  if (preview) {
    const vetted = new Set(result.comparison.map((line) => collapse(line.optimized)));
    const unvetted: string[] = [];
    for (const section of preview.after) {
      for (const line of section.lines) {
        if (!line.changed) continue;
        if (!vetted.has(collapse(line.text))) unvetted.push(line.text);
      }
    }
    if (unvetted.length > 0) {
      add(
        "C4_unvetted_comparison_entry",
        "FAIL",
        `${unvetted.length} rewritten line(s) in the document view are not in the engine's vetted comparison set.`,
        unvetted,
      );
    }

    // Every "before" the candidate is shown must be their own text, verbatim.
    //
    // Two grades of failure, deliberately separated. The normaliser strips a
    // leading bullet glyph from every line it classifies as a bullet, and
    // that glyph set includes "+" — so a contact line reading "+966 5..."
    // legitimately reaches the report as "966 5...". That is a fidelity gap
    // worth seeing, but it is not the same defect as showing the candidate a
    // sentence they never wrote, and grading them alike would bury the
    // second under the first.
    const haystack = collapse(observation.extractedText);
    const glyphless = collapse(
      observation.extractedText.split("\n").map(stripBulletGlyph).join("\n"),
    );

    const notVerbatim: string[] = [];
    const glyphOnly: string[] = [];

    for (const line of result.comparison) {
      const needle = collapse(line.original).replace(/…+$/, "").trim();
      if (needle.length === 0 || haystack.includes(needle)) continue;
      if (glyphless.includes(needle)) glyphOnly.push(line.original);
      else notVerbatim.push(line.original);
    }

    if (notVerbatim.length > 0) {
      add(
        "C4_comparison_original_not_verbatim",
        "FAIL",
        `${notVerbatim.length} "before" line(s) do not appear verbatim in the extracted CV text.`,
        notVerbatim,
      );
    }
    if (glyphOnly.length > 0) {
      add(
        "C4_comparison_original_glyph_stripped",
        "REVIEW",
        `${glyphOnly.length} "before" line(s) match the CV only after a leading glyph was stripped (a "+" on a phone number is the usual cause).`,
        glyphOnly,
      );
    }
  }

  /* C5 — the recommended package's price is the configured price ---------- */
  if (observation.recommendedPackageId && observation.recommendedPackage) {
    const pkg = observation.recommendedPackage;
    if (pkg.id !== observation.recommendedPackageId) {
      add(
        "C5_package_mismatch",
        "FAIL",
        `Recommended ${observation.recommendedPackageId} but resolved package ${pkg.id}.`,
      );
    }
    if (pkg.price === null || pkg.price <= 0) {
      add(
        "C5_package_price_unconfigured",
        "REVIEW",
        `Recommended package ${pkg.id} has no configured price; the report will say "on request".`,
        { price: pkg.price, currency: pkg.currency },
      );
    }
  } else if (observation.recommendedPackageId) {
    add(
      "C5_package_missing_from_db",
      "FAIL",
      `Recommended package ${observation.recommendedPackageId} is not present in service_packages.`,
    );
  }

  /* C6 — no internal debugging text in anything the candidate reads ------- */
  const debugHits: Array<{ where: string; pattern: string; text: string }> = [];
  for (const surface of customerFacingStrings(observation)) {
    for (const pattern of DEBUG_PATTERNS) {
      if (pattern.re.test(surface.text)) {
        debugHits.push({ where: surface.where, pattern: pattern.label, text: surface.text });
      }
    }
  }
  if (debugHits.length > 0) {
    add(
      "C6_debug_text_in_output",
      "FAIL",
      `${debugHits.length} candidate-facing string(s) contain internal debugging text.`,
      debugHits,
    );
  }

  return flags;
}

export function verdictFor(flags: QaFlag[]): Verdict {
  if (flags.some((flag) => flag.level === "FAIL")) return "FAIL";
  if (flags.length > 0) return "REVIEW";
  return "PASS";
}
