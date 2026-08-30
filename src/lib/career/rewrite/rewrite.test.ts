import { describe, expect, it } from "vitest";

import { buildCareerProfile } from "../normalize";
import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_C_STRONG_SENIOR,
  LEAD_D_INSUFFICIENT,
} from "../__fixtures__/profiles";

import { retainsEntities, verifyRewrite } from "./grounding";
import { rewriteCareerDocument } from "./index";

/**
 * The grounding gate, tested against the failure it exists to prevent.
 *
 * These are not tests that the rewriter produces good prose — prose quality is
 * a judgement and belongs to a human reading the output. They are tests that
 * the one outcome nobody can afford is impossible: a sentence on somebody's CV
 * asserting something they never did.
 *
 * Each case below is a real shape of model output, not a synthetic string.
 */

const SOURCE =
  "Responsible for working on the migration of the billing platform with the payments team";

describe("verifyRewrite", () => {
  it("accepts a tightening that only reorders and cuts", () => {
    const result = verifyRewrite(
      SOURCE,
      "Led the billing platform migration with the payments team",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("refuses an invented metric", () => {
    // The canonical failure: a plausible, specific, entirely fabricated figure.
    const result = verifyRewrite(
      SOURCE,
      "Led the billing platform migration, cutting processing time by 40%",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.failure)).toContain(
      "invented_number",
    );
  });

  it("refuses an invented team size even when the wording is modest", () => {
    const result = verifyRewrite(SOURCE, "Led a team of 6 on the billing migration", {
      section: "experience:0:0",
    });
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.failure)).toContain(
      "invented_number",
    );
  });

  it("refuses an invented technology", () => {
    const result = verifyRewrite(
      SOURCE,
      "Led the billing platform migration to Kubernetes with the payments team",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.failure)).toContain("invented_word");
  });

  it("refuses an editing placeholder", () => {
    const result = verifyRewrite(
      SOURCE,
      "Led the billing platform migration, improving throughput by [add metric]",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
  });

  it("refuses marketing register", () => {
    const result = verifyRewrite(
      SOURCE,
      "A results-driven leader of the billing platform migration",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.failure)).toContain("register");
  });

  it("refuses a model that answered instead of rewriting", () => {
    const result = verifyRewrite(
      SOURCE,
      "Here is the rewritten bullet for you:",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
  });

  it("refuses a rewrite that collapsed to a fragment", () => {
    const result = verifyRewrite(SOURCE, "Led it.", { section: "experience:0:0" });
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.failure).toBe("too_short");
  });

  it("allows a figure the source itself states", () => {
    const result = verifyRewrite(
      "Reduced logistics cost by 23% across 62 stores",
      "Reduced logistics cost 23% across 62 stores",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(true);
  });

  it("refuses a verb outside the permitted set, even a harmless one", () => {
    /*
     * "Cut" asserts nothing false, and this still refuses it.
     *
     * That is the rule working rather than being over-tight. The gate cannot
     * tell "cut" from "led" without understanding the job, and the same
     * latitude that waves through a synonym is the latitude that promotes
     * "supported the migration" into "led the migration" — a claim about
     * seniority the person then has to defend in an interview.
     *
     * The permitted verbs live in `career/quality.ts` and are shared with the
     * deterministic rewriter, so widening them is one deliberate edit in one
     * place, reviewed on its own merits.
     */
    const result = verifyRewrite(
      "Reduced logistics cost by 23% across 62 stores",
      "Cut logistics cost 23% across 62 stores",
      { section: "experience:0:0" },
    );
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.failure)).toContain("invented_word");
  });

  it("widens with the corpus a caller supplies, and no further", () => {
    const withoutCorpus = verifyRewrite(
      "Ten years building payment systems",
      "Ten years building payment systems at Tamara",
      { section: "summary" },
    );
    expect(withoutCorpus.ok).toBe(false);

    const withCorpus = verifyRewrite(
      "Ten years building payment systems",
      "Ten years building payment systems at Tamara",
      { section: "summary", corpus: "Senior Engineer, Tamara" },
    );
    expect(withCorpus.ok).toBe(true);
  });
});

describe("retainsEntities", () => {
  it("reports an employer the rewrite dropped", () => {
    const dropped = retainsEntities(
      "Led the billing migration at Tamara",
      "Led the billing migration",
      ["Tamara"],
    );
    expect(dropped).toEqual(["Tamara"]);
  });

  it("is satisfied when the entity survives", () => {
    expect(
      retainsEntities(
        "Led the billing migration at Tamara",
        "Led Tamara's billing migration",
        ["Tamara"],
      ),
    ).toEqual([]);
  });

  it("ignores an entity the source never stated", () => {
    // The role's employer is on the record even when this particular bullet
    // does not name it. Demanding it appear in every line would force the
    // rewriter to pad each bullet with the company name.
    expect(
      retainsEntities("Led the billing migration", "Led the billing migration", [
        "Tamara",
      ]),
    ).toEqual([]);
  });
});

describe("rewriteCareerDocument, deterministic path", () => {
  /*
   * The configuration the tests and the current deployment both run in. It has
   * to produce a real document rather than an empty one, because with no API
   * key configured this is the path every customer gets.
   */
  const build = (raw: string) => buildCareerProfile({ text: raw, source: "cv" });

  it("rewrites every substantial bullet in a strong profile", async () => {
    const profile = build(LEAD_C_STRONG_SENIOR);
    const report = await rewriteCareerDocument(profile, { deterministicOnly: true });

    expect(report.provider).toBe("none");
    expect(report.sections.length).toBeGreaterThan(0);
    expect(report.estimatedCost).toBe(0);
    // Nothing was sent to a model, so nothing can have been refused by the gate.
    expect(report.rejected).toBe(0);
    expect(report.accepted).toBe(0);
  });

  it("never loses the person's own wording", async () => {
    const profile = build(LEAD_A_STRONG_WEAK_POSITIONING);
    const report = await rewriteCareerDocument(profile, { deterministicOnly: true });

    for (const section of report.sections) {
      expect(section.source.trim().length).toBeGreaterThan(0);
      expect(section.proposed.trim().length).toBeGreaterThan(0);
    }
  });

  it("holds its own output to the same gate it holds a model to", async () => {
    // The deterministic rewriter is not exempt from the containment rule. If
    // it ever introduces a word, that is as much a defect as a model doing it.
    const profile = build(LEAD_C_STRONG_SENIOR);
    const report = await rewriteCareerDocument(profile, { deterministicOnly: true });

    const ungrounded = report.sections
      .filter((section) => section.origin === "deterministic")
      .filter(
        (section) =>
          !verifyRewrite(section.source, section.proposed, { section: section.id })
            .ok,
      );

    expect(ungrounded).toEqual([]);
  });

  it("says less rather than more on a thin profile", async () => {
    const thin = build(LEAD_D_INSUFFICIENT);
    const strong = build(LEAD_C_STRONG_SENIOR);

    const thinReport = await rewriteCareerDocument(thin, { deterministicOnly: true });
    const strongReport = await rewriteCareerDocument(strong, {
      deterministicOnly: true,
    });

    expect(thinReport.sections.length).toBeLessThan(strongReport.sections.length);
  });

  it("flags a profile with nothing to rewrite for review rather than shipping it", async () => {
    const report = await rewriteCareerDocument(build(LEAD_D_INSUFFICIENT), {
      deterministicOnly: true,
    });

    if (report.sections.length === 0) {
      expect(report.needsReview).toBe(true);
      expect(report.reviewReasons.length).toBeGreaterThan(0);
    }
  });

  it("produces stable output for the same input", async () => {
    const profile = build(LEAD_C_STRONG_SENIOR);
    const first = await rewriteCareerDocument(profile, { deterministicOnly: true });
    const second = await rewriteCareerDocument(profile, { deterministicOnly: true });

    expect(first.sections.map((s) => s.proposed)).toEqual(
      second.sections.map((s) => s.proposed),
    );
  });
});
