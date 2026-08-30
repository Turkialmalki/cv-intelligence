#!/usr/bin/env npx tsx
/**
 * Self-check for the QA rule engine.
 *
 * A batch where every CV passes is only reassuring if a failing CV would
 * actually have been caught. This constructs a deliberately broken
 * observation for each rule and asserts that the rule fires — and that a
 * clean observation fires nothing.
 *
 * It runs entirely in memory. No database, no files, no network.
 *
 *   npm run qa:verify-rules
 */

import { analyzeCV } from "../../src/lib/analysis/engine";
import type { AnalysisResult } from "../../src/lib/analysis/schema";
import { buildNarrative } from "../../src/lib/report/narrative";
import type { ServicePackage } from "../../src/lib/packages/client";

import { evaluateConsistency, evaluateRules } from "./rules";
import type { CaseObservation } from "./types";

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                   */
/* -------------------------------------------------------------------------- */

/** A middling English CV: enough structure to score, enough flaws to find. */
const BASE_CV = `Sarah Ahmed Hassan
sarah.hassan@example.com | +966 55 123 4567 | Riyadh, Saudi Arabia

SUMMARY
Operations professional with seven years of experience in retail supply chain
management across the Gulf region. Focused on process improvement and vendor
coordination.

EXPERIENCE
Operations Manager - Almarai Company, Riyadh
Mar 2021 - Present
- Responsible for daily warehouse operations across three distribution sites
- Worked on vendor negotiations and contract renewals with fourteen suppliers
- Helped to reduce order processing time by 22% over two quarters
- Managed a team of 12 warehouse associates and 3 shift supervisors

Logistics Coordinator - Panda Retail, Jeddah
Jun 2018 - Feb 2021
- Assisted with inventory reconciliation and stock level monitoring
- Participated in the rollout of a new warehouse management system
- Involved in coordinating deliveries across 40 retail locations

EDUCATION
Bachelor of Business Administration, King Saud University, 2018

SKILLS
Supply Chain Management, Vendor Negotiation, SAP, Inventory Control,
Microsoft Excel, Team Leadership, Process Improvement
`;

const ARABIC_CV = `سارة أحمد حسن
sarah@example.com | الرياض، المملكة العربية السعودية

الملخص
أخصائية عمليات لديها سبع سنوات من الخبرة في إدارة سلسلة التوريد للتجزئة في
منطقة الخليج مع تركيز على تحسين العمليات والتنسيق مع الموردين.

الخبرة العملية
مديرة عمليات - شركة المراعي، الرياض
٢٠٢١ - الآن
- مسؤول عن العمليات اليومية للمستودعات في ثلاثة مواقع توزيع
- عملت على التفاوض مع الموردين وتجديد العقود مع أربعة عشر مورداً
- ساعدت في تقليل زمن معالجة الطلبات خلال ربعين متتاليين

منسقة لوجستيات - بندة للتجزئة، جدة
٢٠١٨ - ٢٠٢١
- شاركت في تسوية المخزون ومراقبة مستويات المخزون
- شاركت في إطلاق نظام جديد لإدارة المستودعات

التعليم
بكالوريوس إدارة أعمال، جامعة الملك سعود، ٢٠١٨

المهارات
إدارة سلسلة التوريد، التفاوض مع الموردين، ساب، مراقبة المخزون، قيادة الفريق
`;

/**
 * A skills heading whose content yields almost nothing — R11's target. The
 * section is detected, but "Excellent" is the only token that survives the
 * plausibility filter.
 */
const THIN_SKILLS_CV = `Ahmed Ali
ahmed@example.com | Riyadh

SUMMARY
Operations professional with several years of experience in retail supply chain
management across the Gulf region and a focus on process improvement work.

EXPERIENCE
Operations Manager - Almarai, Riyadh
Mar 2021 - Present
- Responsible for daily warehouse operations across three distribution sites
- Worked on vendor negotiations and contract renewals with several suppliers

SKILLS
Excellent
`;

/**
 * Arabic-Indic numerals in the document but no role that resolves a date
 * range — R10's target. Note that an Arabic CV whose roles *are* dated in
 * Arabic-Indic numerals must NOT trigger it, which the paired case asserts.
 */
const UNDATED_ARABIC_CV = `أحمد علي
ahmed@example.com | هاتف ٠٥٥١٢٣٤٥٦٧ | الرياض

الخبرة العملية
مدير عمليات في شركة المراعي بمدينة الرياض
- مسؤول عن العمليات اليومية للمستودعات في ثلاثة مواقع توزيع مختلفة تماما
- عملت على التفاوض مع الموردين وتجديد العقود مع أربعة عشر مورداً كبيراً
منسق لوجستيات في شركة بندة للتجزئة بمدينة جدة
- شاركت في تسوية المخزون ومراقبة مستويات المخزون بشكل يومي ومستمر دائم
`;

/**
 * A CV whose skills heading the lexicon still cannot resolve, so no section is
 * detected and nothing is extracted — R11's companion case.
 *
 * This deliberately no longer uses "SKILLS AND TOOLS": the parser fix made
 * that resolve, which is the point of the fix. The rule stays as a guardrail
 * for the *next* unknown heading, so the fixture uses one — "Skills Matrix",
 * which no alias, qualifier or connective rule reaches.
 */
const UNRECOGNISED_SKILLS_HEADING_CV = `Ahmed Jaad
Tel: 966545540768 | Email: jaad@example.com

Organized and dependable candidate successful at managing multiple priorities
with a positive attitude and a willingness to take on added responsibilities.

PROFESSIONAL EXPERIENCE
DevOps Engineer Jun 2024 - Present
CloudFlo
- Worked on the company website, added new features and pages to the website
- Maintained the web server of the main website and its deployment pipeline
- Collaborated on the cutover plan and design documents for a cloud migration

Skills Matrix
Cisco Email Security | Fast Learning | Critical Thinking | Time Management

EDUCATION
Bachelor of Computer Science, King Saud University, 2024
`;

/**
 * A CV with no skills block of any kind. R11's companion must stay silent
 * here — "no skills extracted" is the correct reading of this document.
 */
const NO_SKILLS_BLOCK_CV = `Haneen Ali Almalki
Jeddah | haneen@example.com

PROFESSIONAL EXPERIENCE
Marketing Specialist, Reviva Clinic, Jeddah
Jan 2024 - Jun 2026
- Created engaging Arabic and English marketing content for social platforms
- Designed visual assets to strengthen the clinic brand identity and reach
- Managed the social media content plan across three separate channels

EDUCATION
Bachelor of Media, King Abdulaziz University, 2023
`;

const PACKAGE: ServicePackage = {
  id: "full_transformation",
  name: "Full Transformation",
  nameAr: "إعادة البناء",
  tagline: "",
  taglineAr: "",
  price: 299,
  compareAt: null,
  currency: "SAR",
  features: [],
  featuresAr: [],
  ctaLabel: "",
  ctaLabelAr: "",
  checkoutUrl: null,
  isRecommended: true,
  isUpsell: false,
  sortOrder: 2,
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function observationFor(text: string, result: AnalysisResult): CaseObservation {
  const narrative = buildNarrative(result, null);
  return {
    filename: "fixture.txt",
    path: "/fixture.txt",
    sizeBytes: text.length,
    format: "txt",
    extractedText: text,
    pageCount: null,
    characters: text.length,
    detectedLanguage: result.language,
    condition: result.condition,
    candidateName: result.candidate.name,
    candidateNameConfident: result.candidate.nameConfident,
    targetRole: null,
    result,
    repeatResult: clone(result),
    narrative,
    documentPreview: null,
    comparisonSuppressed: false,
    recommendedPackageId: narrative.recommendation.packageId,
    recommendedPackage: { ...PACKAGE, id: narrative.recommendation.packageId },
    productionReason: null,
    shadowPackageId: null,
    shadowReason: null,
    shadowDiffers: false,
    leadId: "lead-1",
    analysisId: "analysis-1",
    token: "abcdefghjkmnpqrstuvwxyz23456789",
    reportUrl: "https://example.com/r/abcdefghjkmnpqrstuvwxyz23456789",
    persisted: true,
    reportRenderStatus: "ok",
    reportRenderDetail: null,
    httpStatus: 200,
    parserWarnings: [],
    analysisWarnings: [],
    errors: [],
    dbCounts: {
      analyses: 1,
      cvDocuments: 1,
      findings: result.findings.length,
      improvements: result.comparison.length,
      orders: 0,
      followUps: 0,
      emailEvents: 0,
    },
    storedOverallScore: result.overallScore,
    storedPotentialScore: result.potentialScore,
    durationMs: 1,
  };
}

/* -------------------------------------------------------------------------- */
/* Cases                                                                      */
/* -------------------------------------------------------------------------- */

interface Expectation {
  name: string;
  /** Rule code that must appear. Null means "no flags at all". */
  expect: string | null;
  mutate: (observation: CaseObservation) => void;
}

const CASES: Expectation[] = [
  { name: "clean baseline", expect: null, mutate: () => {} },

  {
    name: "R01 score below 35",
    expect: "R01_score_below_35",
    mutate: (o) => { o.result!.overallScore = 20; },
  },
  {
    name: "R02 score above 95",
    expect: "R02_score_above_95",
    mutate: (o) => { o.result!.overallScore = 97; o.storedOverallScore = 97; },
  },
  {
    name: "R03 uplift over 30",
    expect: "R03_uplift_over_30",
    mutate: (o) => {
      o.result!.overallScore = 40;
      o.result!.potentialScore = 85;
      o.storedOverallScore = 40;
      o.storedPotentialScore = 85;
    },
  },
  {
    name: "R04 weak CV with no findings",
    expect: "R04_weak_cv_no_findings",
    mutate: (o) => { o.result!.overallScore = 30; o.result!.findings = []; },
  },
  {
    name: "R05 weak CV with no comparison",
    expect: "R05_weak_cv_no_comparison",
    mutate: (o) => { o.result!.overallScore = 30; o.result!.comparison = []; },
  },
  {
    name: "R05 weak CV with suppressed comparison",
    expect: "R05_weak_cv_comparison_suppressed",
    mutate: (o) => { o.result!.overallScore = 30; o.comparisonSuppressed = true; },
  },
  {
    name: "R06 strong CV pushed a full rewrite",
    expect: "R06_strong_cv_aggressive_rewrite",
    mutate: (o) => {
      o.result!.overallScore = 88;
      o.storedOverallScore = 88;
      o.result!.findings = o.result!.findings.filter((f) => f.severity !== "critical");
      o.recommendedPackageId = "full_transformation";
    },
  },
  {
    name: "R07 fabricated metric in a rewrite",
    expect: "R07_fabricated_metric",
    mutate: (o) => {
      o.result!.comparison[0]!.original = "Managed the warehouse team";
      o.result!.comparison[0]!.optimized = "Managed a warehouse team of 47, cutting costs 31%";
    },
  },
  {
    name: "R08 placeholder left in a rewrite",
    expect: "R08_placeholder_in_rewrite",
    mutate: (o) => {
      o.result!.comparison[0]!.optimized = "Owned daily operations - [add measurable result]";
    },
  },
  {
    name: "R09 Arabic CV reported as English",
    expect: "R09_arabic_detected_as_english",
    mutate: (o) => { o.extractedText = ARABIC_CV; o.result!.language = "en"; },
  },
  {
    name: "R13 empty recommendation",
    expect: "R13_empty_recommendation",
    mutate: (o) => { o.narrative!.recommendation.body.en = ""; },
  },
  {
    name: "R14 duplicate analysis rows",
    expect: "R14_duplicate_analysis",
    mutate: (o) => { o.dbCounts!.analyses = 2; },
  },
  {
    name: "R14 unexpected order / follow-up / email",
    expect: "R14_unexpected_side_effects",
    mutate: (o) => { o.dbCounts!.followUps = 1; },
  },
  {
    name: "R15 no candidate content after a clean parse",
    expect: "R15_missing_candidate_content",
    mutate: (o) => {
      o.result!.candidate.name = null;
      o.result!.candidate.email = null;
      o.result!.candidate.phone = null;
    },
  },
  {
    name: "R12 report failed to render",
    expect: "R12_report_render_failed",
    mutate: (o) => { o.reportRenderStatus = "failed"; o.reportRenderDetail = "HTTP 500"; },
  },

  {
    name: "C1 non-deterministic scoring",
    expect: "C1_nondeterministic_scoring",
    mutate: (o) => { o.repeatResult!.overallScore = o.result!.overallScore + 4; },
  },
  {
    name: "C2 stored score differs from rendered",
    expect: "C2_report_score_mismatch",
    mutate: (o) => { o.storedOverallScore = o.result!.overallScore + 7; },
  },
  {
    name: "C3 recommendation does not follow the analysis",
    expect: "C3_recommendation_mismatch",
    mutate: (o) => { o.narrative!.recommendation.packageId = "career_presence"; },
  },
  {
    name: "C4 unvetted rewrite in the document view",
    expect: "C4_unvetted_comparison_entry",
    mutate: (o) => {
      o.documentPreview = {
        language: "en",
        contact: { name: null, detail: [] },
        before: [],
        after: [
          {
            type: "experience",
            heading: "Experience",
            lines: [
              { id: "a-0-0", text: "A rewrite the engine never produced", isBullet: true, flags: [], changed: true },
            ],
          },
        ],
        lockedSections: 0,
        truncatedLines: 0,
      };
    },
  },
  {
    name: "C4 before line is not the candidate's own text",
    expect: "C4_comparison_original_not_verbatim",
    mutate: (o) => {
      o.result!.comparison[0]!.original = "A sentence that is nowhere in this CV at all";
      o.documentPreview = {
        language: "en",
        contact: { name: null, detail: [] },
        before: [],
        after: [],
        lockedSections: 0,
        truncatedLines: 0,
      };
    },
  },
  {
    name: "C4 before line differs only by a stripped bullet glyph",
    expect: "C4_comparison_original_glyph_stripped",
    mutate: (o) => {
      // The stripped glyph has to land *inside* the "before" text: a glyph at
      // the very start still leaves the rest a substring of the raw document,
      // so the check never sees it. A section that joins a prose line to a
      // bulleted line beneath it produces exactly that shape.
      //
      // Note this is no longer a "+" — the parser fix means a dialling code
      // is not stripped at all any more. A genuine bullet glyph still is, and
      // that is what this grade exists to report.
      o.extractedText =
        `${BASE_CV}\nCommitted to service excellence.\n• Reliable under pressure and calm in escalations\n`;
      o.result!.comparison[0]!.original =
        "Committed to service excellence. Reliable under pressure and calm in escalations";
      o.repeatResult = JSON.parse(JSON.stringify(o.result)) as typeof o.result;
      o.documentPreview = {
        language: "en",
        contact: { name: null, detail: [] },
        before: [],
        after: [],
        lockedSections: 0,
        truncatedLines: 0,
      };
    },
  },
  {
    name: "C5 recommended package missing from the database",
    expect: "C5_package_missing_from_db",
    mutate: (o) => { o.recommendedPackage = null; },
  },
  {
    name: "C5 recommended package has no price",
    expect: "C5_package_price_unconfigured",
    mutate: (o) => { o.recommendedPackage = { ...PACKAGE, id: o.recommendedPackageId!, price: null }; },
  },
  {
    name: "C6 internal debugging text in candidate copy",
    expect: "C6_debug_text_in_output",
    mutate: (o) => {
      o.narrative!.positioning.current.en = "[repository] getReportByToken failed for undefined";
    },
  },
];

/**
 * Cases that need real text rather than a mutated field, because the rule
 * re-reads the document itself.
 */
interface TextExpectation {
  name: string;
  text: string;
  /** Rule code that must appear, or that must NOT appear when `absent`. */
  code: string;
  absent?: boolean;
}

const TEXT_CASES: TextExpectation[] = [
  {
    name: "R11 skills section present but nothing extractable",
    text: THIN_SKILLS_CV,
    code: "R11_skills_section_but_no_skills",
  },
  {
    name: "R10 Arabic numerals present but no role resolved a date",
    text: UNDATED_ARABIC_CV,
    code: "R10_arabic_date_not_parsed",
  },
  {
    name: "R10 does NOT fire when Arabic-Indic dates parse correctly",
    text: ARABIC_CV,
    code: "R10_arabic_date_not_parsed",
    absent: true,
  },
  {
    name: "R09 does NOT fire on a correctly detected Arabic CV",
    text: ARABIC_CV,
    code: "R09_arabic_detected_as_english",
    absent: true,
  },
  {
    name: "R11 companion fires on an unrecognised skills heading",
    text: UNRECOGNISED_SKILLS_HEADING_CV,
    code: "R11_skills_heading_unrecognised",
  },
  {
    name: "R11 companion stays silent when the CV has no skills block",
    text: NO_SKILLS_BLOCK_CV,
    code: "R11_skills_heading_unrecognised",
    absent: true,
  },
];

/* -------------------------------------------------------------------------- */
/* Runner                                                                     */
/* -------------------------------------------------------------------------- */

function main(): void {
  const baseResult = analyzeCV({ text: BASE_CV, parserPageCount: null });
  const arabicResult = analyzeCV({ text: ARABIC_CV, parserPageCount: null });

  console.log(
    `\nBaseline fixture scores ${baseResult.overallScore} (${baseResult.language}), ` +
      `${baseResult.findings.length} findings, ${baseResult.comparison.length} comparison lines.`,
  );
  console.log(
    `Arabic fixture scores ${arabicResult.overallScore} (${arabicResult.language}), ` +
      `${arabicResult.comparison.length} comparison lines.\n`,
  );

  let failures = 0;

  for (const testCase of CASES) {
    const observation = observationFor(BASE_CV, clone(baseResult));
    testCase.mutate(observation);

    const flags = [...evaluateRules(observation), ...evaluateConsistency(observation)];
    const codes = flags.map((flag) => flag.code);

    const ok =
      testCase.expect === null ? codes.length === 0 : codes.includes(testCase.expect);

    if (ok) {
      console.log(`  \x1b[32m/\x1b[0m ${testCase.name}`);
    } else {
      failures += 1;
      console.log(`  \x1b[31mX\x1b[0m ${testCase.name}`);
      console.log(
        `      expected ${testCase.expect ?? "no flags"}, got [${codes.join(", ") || "none"}]`,
      );
    }
  }

  for (const textCase of TEXT_CASES) {
    const result = analyzeCV({ text: textCase.text, parserPageCount: null });
    const observation = observationFor(textCase.text, result);

    const codes = [...evaluateRules(observation), ...evaluateConsistency(observation)].map(
      (flag) => flag.code,
    );
    const present = codes.includes(textCase.code);
    const ok = textCase.absent ? !present : present;

    if (ok) {
      console.log(`  \x1b[32m/\x1b[0m ${textCase.name}`);
    } else {
      failures += 1;
      console.log(`  \x1b[31mX\x1b[0m ${textCase.name}`);
      console.log(
        `      expected ${textCase.code} to be ${textCase.absent ? "absent" : "present"}, got [${codes.join(", ") || "none"}]`,
      );
    }
  }

  const total = CASES.length + TEXT_CASES.length;
  console.log(
    failures === 0
      ? `\n\x1b[32mAll ${total} rule checks behave as specified.\x1b[0m\n`
      : `\n\x1b[31m${failures}/${total} rule checks did not behave as specified.\x1b[0m\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main();
