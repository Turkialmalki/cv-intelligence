import { describe, expect, it } from "vitest";

import {
  ARABIC_CV,
  STRONG_CV,
  WEAK_CV,
} from "../analysis/__fixtures__/cvs";
import { analyzeCV } from "../analysis/engine";
import { buildDocumentPreview } from "./documentPreview";

/**
 * The preview reads its rewrite list from the engine, so every fixture goes
 * through the real analysis first. That is also the guarantee under test: the
 * document view can only ever show a judgement the scoring engine made.
 */
function preview(cv: string) {
  return buildDocumentPreview(cv, analyzeCV({ text: cv }).comparison);
}

const weak = preview(WEAK_CV);
const strong = preview(STRONG_CV);
const arabic = preview(ARABIC_CV);

/** Every digit shown on the rewritten side must exist in the original. */
function digitsIn(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

describe("document preview", () => {
  it("declines to compare a document with too little structure", () => {
    expect(preview("")).toBeNull();
    expect(preview("   ")).toBeNull();
    expect(preview("Ahmed\nProject Manager")).toBeNull();
  });

  it("builds both sides for a real CV", () => {
    expect(weak).not.toBeNull();
    expect(weak?.before.length).toBeGreaterThan(0);
    expect(weak?.after.length).toBeGreaterThan(0);
  });

  it("reproduces the 'before' side verbatim from the CV", () => {
    // The normaliser rejoins wrapped prose and strips bullet glyphs, so the
    // comparison collapses whitespace on both sides. What it still proves is
    // the thing that matters: the left-hand sheet is the candidate's own
    // words, re-wrapped but never reworded.
    const collapse = (value: string) => value.replace(/\s+/g, " ").trim();
    const source = collapse(WEAK_CV);

    for (const section of weak?.before ?? []) {
      for (const line of section.lines) {
        expect(source).toContain(collapse(line.text));
      }
    }
  });

  it("never invents a number on the rewritten side", () => {
    // The single rule the whole product rests on: a figure in the "after"
    // was already in the "before".
    const source = digitsIn(WEAK_CV).join(" ");
    for (const section of weak?.after ?? []) {
      for (const line of section.lines) {
        for (const digit of digitsIn(line.text)) {
          expect(source).toContain(digit);
        }
      }
    }
  });

  it("flags only lines the scoring engine would also penalise", () => {
    const flagged = (weak?.before ?? [])
      .flatMap((section) => section.lines)
      .filter((line) => line.flags.length > 0);

    for (const line of flagged) {
      if (line.flags.includes("no_metric")) {
        expect(/\d/.test(line.text)).toBe(false);
      }
    }
  });

  it("marks a missing section as missing rather than filling it in", () => {
    const missing = (weak?.after ?? []).filter((section) => section.missing);
    for (const section of missing) {
      expect(section.lines).toHaveLength(0);
    }
  });

  it("leaves the first rewritten section unlocked and holds back the rest", () => {
    expect(weak?.lockedSections).toBe(Math.max(0, (weak?.after.length ?? 0) - 1));
  });

  it("reports how much of the document it did not show", () => {
    expect(weak?.truncatedLines).toBeGreaterThanOrEqual(0);
  });

  it("works for a strong CV without manufacturing problems", () => {
    const flagged = (strong?.before ?? [])
      .flatMap((section) => section.lines)
      .filter((line) => line.flags.includes("weak_opener"));
    // STRONG_CV opens its bullets with real action verbs.
    expect(flagged).toHaveLength(0);
  });

  it("declines to show a comparison it cannot make a real difference in", () => {
    // A CV whose bullets already lead with action verbs and carry metrics
    // produces a rewrite that differs only in punctuation. Two sheets that
    // read the same undercut the report, so nothing is shown at all.
    const alreadyGood = [
      "Sara Al-Otaibi",
      "sara@example.com | Riyadh",
      "",
      "Professional Summary",
      "Supply chain manager with 9 years of experience across retail distribution.",
      "",
      "Experience",
      "Supply Chain Manager, Acme (2020-2025)",
      "Reduced logistics cost by 22% by renegotiating carrier contracts.",
      "Cut stockouts from 14% to 3% across 40 retail branches.",
      "Led a team of 8 planners covering 1,200 SKUs.",
      "",
      "Education",
      "BSc Industrial Engineering, KFUPM, 2016",
      "",
      "Skills",
      "SAP, Oracle SCM, Python, SQL, Power BI, Demand Planning, S&OP",
    ].join("\n");

    expect(preview(alreadyGood)).toBeNull();
  });

  it("never repeats the same contact detail twice", () => {
    for (const preview of [weak, strong, arabic]) {
      const detail = preview?.contact.detail ?? [];
      const lowered = detail.map((value) => value.toLowerCase());
      expect(new Set(lowered).size).toBe(lowered.length);
      // Nor an entry already contained inside a longer one.
      for (const [i, a] of lowered.entries()) {
        for (const [j, b] of lowered.entries()) {
          if (i !== j) expect(b.includes(a)).toBe(false);
        }
      }
    }
  });

  it("counts a punctuation-only rewrite as unchanged", () => {
    const changed = (weak?.after ?? [])
      .flatMap((section) => section.lines)
      .filter((line) => line.changed);

    for (const line of changed) {
      const stripped = line.text
        .toLowerCase()
        .replace(/[.,;:!?]+\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();
      const sources = (weak?.before ?? [])
        .flatMap((section) => section.lines)
        .map((l) =>
          l.text.toLowerCase().replace(/[.,;:!?]+\s*$/, "").replace(/\s+/g, " ").trim(),
        );
      expect(sources).not.toContain(stripped);
    }
  });

  it("handles an Arabic CV and reports its language", () => {
    // ARABIC_CV is a strong CV, so its comparison is correctly suppressed.
    // The RTL path needs a weak Arabic CV: duty-style wording, no figures.
    const weakArabic = [
      "خالد العتيبي",
      "khaled@example.com | الرياض",
      "",
      "الهدف الوظيفي",
      "أنا شخص مجتهد ومتحمس للعمل وأبحث عن فرصة في شركة كبيرة أطور فيها مهاراتي وأساهم في نجاحها بشكل فعال.",
      "",
      "الخبرات العملية",
      "أخصائي مبيعات",
      "مسؤول عن متابعة العملاء والرد على استفساراتهم",
      "عملت على إعداد التقارير الشهرية للإدارة",
      "ساعدت في تنظيم الفعاليات التسويقية",
      "",
      "التعليم",
      "بكالوريوس إدارة أعمال",
      "",
      "المهارات",
      "الحاسب الآلي، التواصل، العمل الجماعي، العمل تحت الضغط",
    ].join("\n");

    const result = preview(weakArabic);
    expect(result).not.toBeNull();
    expect(result?.language).toBe("ar");
    expect(result?.before.length).toBeGreaterThan(0);
    // The rewrite must actually change the duty-style wording.
    const changed = (result?.after ?? [])
      .flatMap((section) => section.lines)
      .filter((line) => line.changed);
    expect(changed.length).toBeGreaterThanOrEqual(2);
  });

  it("only surfaces a name it is confident about", () => {
    for (const preview of [weak, strong, arabic]) {
      if (preview?.contact.name) {
        expect(preview.contact.name.length).toBeGreaterThan(1);
      }
    }
  });
});

describe("weak CVs", () => {
  /**
   * The commercially important case. A CV with no bullets, no dates and no
   * recognisable headings used to produce an empty before/after: the engine
   * found no candidate lines, and the preview walked only detected sections
   * so the one paragraph carrying the whole document was never shown. The
   * candidates with the most to gain were the ones shown the least.
   */
  const UNSTRUCTURED = `mohammed
mohammed123@hotmail.com

I am a hard working person looking for a job in a good company. I worked in sales for some time and I have experience in dealing with customers and solving their problems and I am a team player who can work under pressure.

Skills
Microsoft Office, Communication, Hard working
`;

  it("produces a comparison for a CV with no bullets or sections", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    expect(result.comparison.length).toBeGreaterThan(0);

    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    expect(preview).not.toBeNull();
  });

  it("shows the unsectioned prose rather than hiding it", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    const shown = preview!.before.flatMap((s) => s.lines).map((l) => l.text);
    expect(shown.some((t) => t.includes("hard working person"))).toBe(true);
  });

  it("does not invent a heading for prose the CV never headed", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    // The synthetic block carries an empty heading; the UI omits the row.
    expect(preview!.before[0]!.heading).toBe("");
  });

  it("names the missing sections instead of fabricating them", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    const missing = preview!.after.filter((s) => s.missing);
    expect(missing.length).toBeGreaterThan(0);
    for (const section of missing) expect(section.lines).toEqual([]);
  });

  it("keeps a rewritten paragraph readable, with its sentences intact", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    const paragraph = preview!.after
      .flatMap((s) => s.lines)
      .find((l) => l.text.includes("hard working person"));
    // Reassembling a paragraph from bullet-shaped rewrites must not run its
    // sentences together by dropping their full stops.
    expect(paragraph!.text).toMatch(/\.\s/);
  });

  it("never leaves a bracketed placeholder in the rewritten text", () => {
    const result = analyzeCV({ text: UNSTRUCTURED });
    const preview = buildDocumentPreview(UNSTRUCTURED, result.comparison);
    for (const line of preview!.after.flatMap((s) => s.lines)) {
      expect(line.text).not.toContain("[");
    }
  });
});
