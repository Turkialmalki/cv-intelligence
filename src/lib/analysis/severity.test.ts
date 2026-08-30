import { describe, expect, it } from "vitest";

import { analyzeCV } from "./engine";
import { EXPECTED_SECTIONS } from "./lexicon";
import { buildRecommendation } from "../report/narrative";
import { applyNarrativeOverrides } from "../report/overrides";
import { buildNarrative } from "../report/narrative";
import { PACKAGE_IDS } from "../packages/ids";
import type { AnalysisResult, Severity } from "./schema";

/**
 * Stage 1 calibration regression tests.
 *
 * These pin the severity corrections made after the 17-CV batch. Severity
 * drives both the candidate-facing report and the recommendation gate, so a
 * silent regression here is expensive in both directions: it either alarms a
 * candidate about a heading or upsells them a rebuild they do not need.
 */

/** A competent CV whose bullets carry no figures — the case that motivated this. */
const QUALITATIVE_CV = `Haneen Ali Almalki
haneen@example.com | +966 50 779 7656 | Jeddah, Saudi Arabia

PROFESSIONAL EXPERIENCE
Visual Content Marketing Specialist - Reviva Clinic, Jeddah
Jan 2024 - Jun 2026
- Created engaging Arabic and English marketing content for social media platforms
- Designed visual assets using Canva and Photoshop to strengthen brand identity
- Managed social media content planning, publishing and audience engagement
- Coordinated partnerships with external agencies and media production teams

Marketing Coordinator - Jeddah Media House
Feb 2021 - Dec 2023
- Produced campaign material for retail clients across the western region
- Delivered event documentation and audiovisual coverage for corporate clients

EDUCATION
Bachelor of Media, King Abdulaziz University, 2020

SKILLS
Digital Marketing, Content Creation, Adobe Photoshop, Canva, Public Relations
`;

/**
 * Nothing a reader could evaluate — the genuinely critical case.
 *
 * `achievement.no_content` only fires when every fallback tier comes back
 * empty: no parsed roles, no experience section, no bullets, and no line long
 * enough to be a statement. That is deliberately hard to reach, which is the
 * point — it is the one achievement finding that says the document has no
 * substance, as opposed to no figures.
 */
const NO_CONTENT_CV = `Mohammed Saleh
mohammed@example.com
Riyadh

EDUCATION
King Saud University

SKILLS
Excel
Word
PowerPoint
`;

function findingById(result: AnalysisResult, id: string) {
  return result.findings.find((finding) => finding.id === id);
}

function severityOf(result: AnalysisResult, id: string): Severity | undefined {
  return findingById(result, id)?.severity;
}

/* -------------------------------------------------------------------------- */
/* Severity                                                                   */
/* -------------------------------------------------------------------------- */

describe("Stage 1 severity corrections", () => {
  it("keeps achievement.no_content critical", () => {
    const result = analyzeCV({ text: NO_CONTENT_CV, parserPageCount: null });
    const finding = findingById(result, "achievement.no_content");
    expect(finding, "no_content should fire on a CV with no descriptions").toBeDefined();
    expect(finding?.severity).toBe("critical");
  });

  it("reports achievement.no_measurable_results as high, not critical", () => {
    const result = analyzeCV({ text: QUALITATIVE_CV, parserPageCount: null });
    expect(severityOf(result, "achievement.no_measurable_results")).toBe("high");
  });

  it("reports a missing education section as high", () => {
    const result = analyzeCV({
      text: QUALITATIVE_CV.replace(/EDUCATION[\s\S]*?\n\n/, ""),
      parserPageCount: null,
    });
    expect(severityOf(result, "structure.missing_education")).toBe("high");
  });

  it("reports a missing skills section as high", () => {
    const result = analyzeCV({
      text: QUALITATIVE_CV.replace(/SKILLS[\s\S]*$/, ""),
      parserPageCount: null,
    });
    expect(severityOf(result, "structure.missing_skills")).toBe("high");
  });

  it("reports a missing summary section as low", () => {
    const result = analyzeCV({ text: QUALITATIVE_CV, parserPageCount: null });
    expect(severityOf(result, "structure.missing_summary")).toBe("low");
  });

  it("keeps a missing experience section critical", () => {
    const result = analyzeCV({ text: NO_CONTENT_CV, parserPageCount: null });
    expect(severityOf(result, "structure.missing_experience")).toBe("critical");
    expect(severityOf(result, "experience.no_history")).toBe("critical");
  });

  it("keeps contact.missing_email critical", () => {
    const result = analyzeCV({
      text: QUALITATIVE_CV.replace("haneen@example.com | ", ""),
      parserPageCount: null,
    });
    expect(severityOf(result, "contact.missing_email")).toBe("critical");
  });

  it("declares section severity independently of the score weight", () => {
    // The regression this guards: severity used to be derived from
    // `required`, so it could not be corrected without moving the score.
    const education = EXPECTED_SECTIONS.find((s) => s.type === "education");
    const experience = EXPECTED_SECTIONS.find((s) => s.type === "experience");
    expect(education?.required).toBe(true);
    expect(education?.severity).toBe("high");
    expect(experience?.required).toBe(true);
    expect(experience?.severity).toBe("critical");
  });
});

/* -------------------------------------------------------------------------- */
/* Candidate-facing language                                                  */
/* -------------------------------------------------------------------------- */

describe("achievement language", () => {
  it("does not tell a candidate with real achievements that they have none", () => {
    const result = analyzeCV({ text: QUALITATIVE_CV, parserPageCount: null });
    const finding = findingById(result, "achievement.no_measurable_results");
    expect(finding).toBeDefined();

    const copy = `${finding?.title} ${finding?.description} ${finding?.recommendation}`;
    expect(copy).not.toMatch(/no achievements/i);
    expect(copy).not.toMatch(/nothing for a recruiter to evaluate/i);
    // "None of your bullets…" was the old title and read as a verdict on the
    // work rather than on the evidence for it.
    expect(finding?.title).not.toMatch(/^None of your bullets/i);
  });

  it("hedges the ask so a candidate is never pushed to invent a figure", () => {
    const result = analyzeCV({ text: QUALITATIVE_CV, parserPageCount: null });
    const finding = findingById(result, "achievement.no_measurable_results");
    expect(finding?.recommendation).toMatch(/where you have|if you have|where available/i);
    expect(finding?.recommendation).toMatch(/rather than estimating|can evidence/i);
  });

  it("still says plainly when there is genuinely no content to evaluate", () => {
    const result = analyzeCV({ text: NO_CONTENT_CV, parserPageCount: null });
    const finding = findingById(result, "achievement.no_content");
    expect(finding?.title).toMatch(/No achievement statements/i);
  });
});

/* -------------------------------------------------------------------------- */
/* Career Presence                                                            */
/* -------------------------------------------------------------------------- */

describe("career presence is never an automatic recommendation", () => {
  const CVS = [QUALITATIVE_CV, NO_CONTENT_CV];

  it("is never chosen by CV analysis", () => {
    for (const text of CVS) {
      const result = analyzeCV({ text, parserPageCount: null });
      for (const role of [null, "Marketing Manager"]) {
        expect(buildRecommendation(result, role).packageId).not.toBe("career_presence");
      }
    }
  });

  it("only ever recommends one of the two CV-derived tiers", () => {
    for (const text of CVS) {
      const result = analyzeCV({ text, parserPageCount: null });
      expect(["intelligence_review", "full_transformation"]).toContain(
        buildRecommendation(result, null).packageId,
      );
    }
  });

  it("remains an available package", () => {
    // It is still sold and still rendered; only the automatic badge is barred.
    expect(PACKAGE_IDS).toContain("career_presence");
  });

  it("can still be set manually by an admin override", () => {
    const result = analyzeCV({ text: QUALITATIVE_CV, parserPageCount: null });
    const narrative = buildNarrative(result, null);
    expect(narrative.recommendation.packageId).not.toBe("career_presence");

    const overridden = applyNarrativeOverrides(narrative, {
      recommendedPackageId: "career_presence",
    });
    expect(overridden.recommendation.packageId).toBe("career_presence");
  });
});
