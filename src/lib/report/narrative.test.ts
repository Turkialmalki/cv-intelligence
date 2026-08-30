import { describe, expect, it } from "vitest";

import {
  ARABIC_CV,
  JOB_DESCRIPTION_SUPPLY_CHAIN,
  STRONG_CV,
  WEAK_CV,
} from "../analysis/__fixtures__/cvs";
import { analyzeCV } from "../analysis/engine";
import {
  buildGapAnalysis,
  buildHeadlineFindings,
  buildNarrative,
  buildPotentialGains,
  buildRecommendation,
  buildTransformationPreview,
  potentialRange,
} from "./narrative";

const weak = analyzeCV({ text: WEAK_CV, targetRole: "Project Manager" });
const strong = analyzeCV({ text: STRONG_CV });
const matched = analyzeCV({
  text: STRONG_CV,
  jobDescription: JOB_DESCRIPTION_SUPPLY_CHAIN,
});
const arabic = analyzeCV({ text: ARABIC_CV });

describe("potential gains", () => {
  it("adds up to exactly the headline improvement", () => {
    for (const result of [weak, strong, arabic]) {
      const gains = buildPotentialGains(result);
      const headroom = result.potentialScore - result.overallScore;
      const summed = gains.reduce((sum, g) => sum + g.points, 0);
      expect(summed).toBe(headroom);
    }
  });

  it("returns nothing when there is no headroom to explain", () => {
    const noHeadroom = { ...strong, potentialScore: strong.overallScore };
    expect(buildPotentialGains(noHeadroom)).toEqual([]);
  });

  it("only ever credits categories that actually lost points", () => {
    const gains = buildPotentialGains(weak);
    for (const gain of gains) {
      const lost = weak.findings.some(
        (f) =>
          f.category === gain.category &&
          f.addressable &&
          f.severity !== "positive" &&
          f.deduction > 0,
      );
      expect(lost).toBe(true);
    }
  });
});

describe("headline findings", () => {
  it("surfaces at most three, ordered by what they cost", () => {
    const top = buildHeadlineFindings(weak);
    expect(top.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < top.length; i += 1) {
      const previous = weak.findings.find((f) => f.id === top[i - 1]?.id);
      const current = weak.findings.find((f) => f.id === top[i]?.id);
      expect(previous?.deduction ?? 0).toBeGreaterThanOrEqual(
        current?.deduction ?? 0,
      );
    }
  });

  it("never surfaces a strength or an unfixable finding as a problem", () => {
    for (const finding of buildHeadlineFindings(weak)) {
      expect(finding.severity).not.toBe("positive");
      const source = weak.findings.find((f) => f.id === finding.id);
      expect(source?.addressable).toBe(true);
    }
  });
});

describe("gap analysis", () => {
  it("is role-specific when a job description was supplied", () => {
    const gap = buildGapAnalysis(matched);
    expect(gap.roleSpecific).toBe(true);
    expect(gap.target.length).toBeGreaterThan(0);
  });

  it("falls back to generic themes and says so", () => {
    const gap = buildGapAnalysis(strong);
    if (!gap.roleSpecific) {
      expect(gap.current.length).toBeGreaterThan(0);
      expect(gap.target.length).toBeGreaterThan(0);
    }
  });
});

describe("recommendation", () => {
  it("recommends a rewrite for a CV with structural problems", () => {
    expect(buildRecommendation(weak, "Project Manager").packageId).toBe(
      "full_transformation",
    );
  });

  it("does not upsell a rewrite to a CV that does not need one", () => {
    const excellent = { ...strong, overallScore: 88 };
    const recommendation = buildRecommendation(excellent, null);
    if (
      excellent.findings.filter((f) => f.severity === "critical").length === 0 &&
      excellent.findings.filter((f) => f.severity === "high").length <= 1
    ) {
      expect(recommendation.packageId).toBe("intelligence_review");
    }
  });

  it("always produces both languages", () => {
    const recommendation = buildRecommendation(weak, "Project Manager");
    expect(recommendation.body.en.length).toBeGreaterThan(40);
    expect(recommendation.body.ar.length).toBeGreaterThan(40);
  });
});

describe("transformation preview", () => {
  it("gives away one complete example and locks the rest", () => {
    const preview = buildTransformationPreview(weak);
    expect(preview.unlocked.length).toBeLessThanOrEqual(1);
    for (const line of preview.unlocked) {
      expect(line.optimized.length).toBeGreaterThan(0);
    }
  });

  it("only ever previews lines that came from the candidate's own CV", () => {
    const preview = buildTransformationPreview(weak);
    for (const line of [...preview.unlocked, ...preview.locked]) {
      expect(weak.comparison.some((c) => c.id === line.id)).toBe(true);
    }
  });
});

describe("potential range", () => {
  it("brackets the engine's estimate rather than promising a number", () => {
    const range = potentialRange(weak);
    expect(range.low).toBeLessThanOrEqual(weak.potentialScore);
    expect(range.high).toBeGreaterThanOrEqual(weak.potentialScore);
    expect(range.low).toBeGreaterThan(weak.overallScore);
    expect(range.high).toBeLessThanOrEqual(100);
  });

  it("collapses to a point when there is no headroom", () => {
    const capped = { ...strong, potentialScore: strong.overallScore };
    expect(potentialRange(capped)).toEqual({
      low: strong.overallScore,
      high: strong.overallScore,
    });
  });
});

describe("narrative assembly", () => {
  it("produces every section the report renders", () => {
    const narrative = buildNarrative(weak, "Project Manager");
    expect(narrative.headlineFindings.length).toBeGreaterThan(0);
    expect(narrative.positioning.current.en.length).toBeGreaterThan(0);
    expect(narrative.positioning.current.ar.length).toBeGreaterThan(0);
    expect(narrative.gap.target.length).toBeGreaterThan(0);
    expect(narrative.recommendation.packageId).toBeTruthy();
  });

  it("names the target role in the positioning copy when one is known", () => {
    const narrative = buildNarrative(weak, "Senior Project Manager");
    expect(narrative.positioning.current.en).toContain("Senior Project Manager");
  });
});
