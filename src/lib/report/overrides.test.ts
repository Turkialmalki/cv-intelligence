import { describe, expect, it } from "vitest";

import { WEAK_CV } from "../analysis/__fixtures__/cvs";
import { analyzeCV } from "../analysis/engine";
import { buildNarrative } from "./narrative";
import {
  applyNarrativeOverrides,
  applyOverrides,
  parseOverrides,
} from "./overrides";

const result = analyzeCV({ text: WEAK_CV, targetRole: "Project Manager" });

describe("parsing stored overrides", () => {
  it("treats a missing value as no overrides", () => {
    expect(parseOverrides(null)).toEqual({});
    expect(parseOverrides(undefined)).toEqual({});
  });

  it("rejects anything that is not a known override", () => {
    // An unknown key means the stored blob is not what this code expects, and
    // silently ignoring it would let a bad write reach a candidate's report.
    expect(parseOverrides({ notARealField: "x" })).toEqual({});
  });

  it("keeps a valid override", () => {
    expect(parseOverrides({ recommendation: "Do the rewrite." })).toEqual({
      recommendation: "Do the rewrite.",
    });
  });
});

describe("applying overrides to an analysis", () => {
  it("leaves the result untouched when there are none", () => {
    expect(applyOverrides(result, {})).toBe(result);
  });

  it("removes a hidden finding from the findings and the priorities alike", () => {
    const target = result.findings.find((f) => f.severity !== "positive");
    expect(target).toBeDefined();

    const next = applyOverrides(result, {
      hiddenFindingIds: [target?.id ?? ""],
    });

    expect(next.findings.some((f) => f.id === target?.id)).toBe(false);
    expect(next.priorities.some((p) => p.id === target?.id)).toBe(false);
  });

  it("applies an edited rewrite without touching the original line", () => {
    const line = result.comparison[0];
    expect(line).toBeDefined();

    const next = applyOverrides(result, {
      rewrites: { [line?.id ?? ""]: "A better rewrite." },
    });

    const updated = next.comparison.find((c) => c.id === line?.id);
    expect(updated?.optimized).toBe("A better rewrite.");
    expect(updated?.original).toBe(line?.original);
  });

  it("reclassifies an adjusted score and keeps the potential above it", () => {
    const next = applyOverrides(result, { overallScore: 84, scoreNote: "x" });
    expect(next.overallScore).toBe(84);
    expect(next.classification).toBe("strong");
    expect(next.potentialScore).toBeGreaterThanOrEqual(84);
  });

  it("does not mutate the analysis it was given", () => {
    const before = JSON.stringify(result);
    applyOverrides(result, { overallScore: 10, hiddenFindingIds: ["x"] });
    expect(JSON.stringify(result)).toBe(before);
  });
});

describe("applying overrides to the narrative", () => {
  const narrative = buildNarrative(result, "Project Manager");

  it("replaces the recommendation in both languages", () => {
    const next = applyNarrativeOverrides(narrative, {
      recommendation: "Start with the summary.",
    });
    expect(next.recommendation.body.en).toBe("Start with the summary.");
    expect(next.recommendation.body.ar).toBe("Start with the summary.");
  });

  it("changes the recommended package only to a real one", () => {
    const valid = applyNarrativeOverrides(narrative, {
      recommendedPackageId: "career_presence",
    });
    expect(valid.recommendation.packageId).toBe("career_presence");

    const invalid = applyNarrativeOverrides(narrative, {
      recommendedPackageId: "gold_plated_deluxe",
    });
    expect(invalid.recommendation.packageId).toBe(
      narrative.recommendation.packageId,
    );
  });
});
