import { describe, expect, it } from "vitest";

import { analyzeCV } from "./engine";
import {
  ARABIC_CV,
  ARABIC_CV_DISASSOCIATED,
  MIXED_LANGUAGE_CV,
} from "./__fixtures__/cvs";
import { normalizeForMatch } from "./fold";
import {
  GENERIC_SKILLS,
  MONTHS,
  STOPWORDS,
  STRONG_ACTION_VERBS,
  WEAK_OPENERS,
} from "./lexicon";
import { detectLanguage, normalizeCV, parseDateRange } from "./normalize";
import { rewriteBullet, rewriteSummary } from "./rewrite";
import {
  hasMetric,
  isGenericSkill,
  startsWithStrongVerb,
  startsWithWeakOpener,
} from "./signals";

/**
 * Arabic is a first-class input to this engine, not a translation of the
 * English path. Every test here pins a bug that was real: an Arabic CV was
 * being scored by rules that could not, in principle, fire on Arabic text.
 */

describe("lexicon canonicalisation", () => {
  /**
   * The invariant that makes every other Arabic rule work.
   *
   * Lookups are performed against `normalizeForMatch` output, which folds
   * hamza, teh marbuta, alef maksura, shadda and the Farsi letter forms. A
   * table entry authored in natural spelling therefore has to be folded at
   * construction or it can never be matched by anything. Twenty-five entries
   * across four tables were dead exactly this way — including "أنجزت",
   * "مسؤول", "القيادة" and "إدارة الوقت", which are among the most common
   * words in the Saudi CV market.
   *
   * This is written as a structural invariant rather than a list of specific
   * words so that a future entry added in natural spelling cannot quietly
   * reintroduce the bug.
   */
  const tables: Array<[string, Iterable<string>]> = [
    ["STRONG_ACTION_VERBS", STRONG_ACTION_VERBS],
    ["WEAK_OPENERS", WEAK_OPENERS],
    ["GENERIC_SKILLS", GENERIC_SKILLS],
    ["STOPWORDS", STOPWORDS],
    ["MONTHS", MONTHS],
  ];

  for (const [name, table] of tables) {
    it(`${name} contains only canonical entries`, () => {
      const uncanonical = [...table].filter(
        (entry) => normalizeForMatch(entry) !== entry,
      );
      expect(uncanonical).toEqual([]);
    });
  }
});

describe("Arabic date parsing", () => {
  /**
   * `YEAR_RE` is ASCII-only and was being run against the *raw* line while the
   * gate above it ran against the folded one. An Arabic CV dated "٢٠١٩ - ٢٠٢٣"
   * passed the gate, yielded no years, and had its entire date range dropped —
   * taking tenure, gap detection and date-structure scoring with it.
   */
  it("reads Arabic-Indic digits", () => {
    expect(parseDateRange("٢٠١٩ - ٢٠٢٣")).toMatchObject({
      startYear: 2019,
      endYear: 2023,
      hasStart: true,
      hasEnd: true,
    });
  });

  it("reads Persian/Eastern digits", () => {
    expect(parseDateRange("۲۰۱۹ - ۲۰۲۳")).toMatchObject({
      startYear: 2019,
      endYear: 2023,
    });
  });

  it("reads Arabic month names with Arabic-Indic years", () => {
    expect(parseDateRange("يناير ٢٠١٩ - ديسمبر ٢٠٢٣")).toMatchObject({
      startYear: 2019,
      endYear: 2023,
    });
  });

  it("reads an open-ended Arabic range and keeps the start year", () => {
    expect(parseDateRange("٢٠١٩ - حتى الآن")).toMatchObject({
      startYear: 2019,
      isCurrent: true,
      hasStart: true,
    });
  });

  it("reads Hijri month names", () => {
    // "جمادى" folds to "جمادي" and "ذو الحجة" to "ذو الحجه"; both were absent
    // from the alternation in their folded form and so never matched.
    expect(parseDateRange("جمادى الأولى ١٤٤٠")).not.toBeNull();
    expect(parseDateRange("ذو الحجة ١٤٤١")).not.toBeNull();
  });

  it("still reads Western dates unchanged", () => {
    expect(parseDateRange("2019 - Present")).toMatchObject({
      startYear: 2019,
      isCurrent: true,
    });
    expect(parseDateRange("Mar 2021 - Feb 2023")).toMatchObject({
      startYear: 2021,
      endYear: 2023,
    });
  });

  it("dates every role in the Arabic fixture", () => {
    const doc = normalizeCV(ARABIC_CV);
    expect(doc.experience.length).toBeGreaterThanOrEqual(2);
    for (const entry of doc.experience) {
      expect(entry.dateRange?.startYear).toBeTypeOf("number");
    }
  });
});

describe("Arabic metric detection", () => {
  const measured = [
    "أنجزت 12 مشروعًا",
    "أنجزت ١٢ مشروعًا",
    "أنجزت ۱۲ مشروعًا",
    "خفضت التكاليف بنسبة ٣٥٪",
    "خفضت التكاليف بنسبة 35%",
    "وفرت ١٢٠٠٠ ر.س سنوياً",
    "وفرت 120,000 ريال سنوياً",
    "زادت الإيرادات ١.٥ مليون ريال",
    "أدرت فريقًا مكوّنًا من ١٢ شخصًا",
    "خدمت ٥٠٠٠ عميل",
  ];

  for (const line of measured) {
    it(`counts as measurable: ${line}`, () => {
      expect(hasMetric(line)).toBe(true);
    });
  }

  it("does not invent a metric where there is none", () => {
    expect(hasMetric("مسؤول عن المهام اليومية")).toBe(false);
    expect(hasMetric("عملت على تطوير العمليات")).toBe(false);
  });
});

describe("Arabic verb and skill signals", () => {
  // Each of these is written the way a candidate writes it. All of them
  // returned the wrong answer before the tables were canonicalised.
  it("recognises strong Arabic openers in natural spelling", () => {
    for (const line of [
      "أنجزت المشروع قبل الموعد",
      "أطلقت حملة تسويقية جديدة",
      "أدرت فريق التشغيل",
      "أشرفت على فريق المبيعات",
      "أسست وحدة تحليل البيانات",
    ]) {
      expect(startsWithStrongVerb(line), line).toBe(true);
    }
  });

  it("recognises weak Arabic openers in both hamza spellings", () => {
    expect(startsWithWeakOpener("مسؤول عن المهام اليومية")).toBe(true);
    expect(startsWithWeakOpener("مسئول عن التقارير الشهرية")).toBe(true);
  });

  it("recognises generic Arabic skills", () => {
    for (const skill of [
      "القيادة",
      "إدارة الوقت",
      "الحاسب الآلي",
      "مايكروسوفت أوفيس",
    ]) {
      expect(isGenericSkill(skill), skill).toBe(true);
    }
  });
});

describe("Arabic structural analysis", () => {
  /**
   * The orphan detector asked whether a line started with `[A-Z]`. Arabic is
   * caseless, so on an Arabic CV it could only ever count bullet lines — and a
   * flattened two-column Arabic CV has no bullets by definition. The document
   * below was previously awarded a *positive* "clean structure" finding.
   */
  it("detects content disassociated from its roles in an Arabic CV", () => {
    const result = analyzeCV({ text: ARABIC_CV_DISASSOCIATED });
    const ids = result.findings.map((f) => f.id);
    expect(ids).toContain("ats.content_disassociated");
    expect(ids).not.toContain("ats.clean_structure");
  });

  it("flags a first-person Arabic summary", () => {
    const withPronoun = analyzeCV({
      text: ARABIC_CV.replace(
        "مدير تسويق رقمي بخبرة",
        "أنا مدير تسويق رقمي ولدي خبرة",
      ),
    });
    expect(withPronoun.findings.map((f) => f.id)).toContain(
      "readability.first_person_summary",
    );
  });

  it("does not flag ordinary third-person Arabic as first person", () => {
    const result = analyzeCV({ text: ARABIC_CV });
    expect(result.findings.map((f) => f.id)).not.toContain(
      "readability.first_person_summary",
    );
  });
});

describe("mixed Arabic/English CVs", () => {
  it("is not misread as an English document", () => {
    // The fixture is Arabic-dominant prose carrying Latin tool names, so "ar"
    // is the correct label; the failure mode that matters is "en", which
    // would route it down the English-only heuristics.
    expect(["ar", "mixed"]).toContain(detectLanguage(MIXED_LANGUAGE_CV));
  });

  it("reads a Latin-script skills list inside an Arabic section", () => {
    const doc = normalizeCV(MIXED_LANGUAGE_CV);
    for (const skill of ["SQL", "Python", "Power BI"]) {
      expect(doc.skills, skill).toContain(skill);
    }
  });

  it("reads dates written in both digit systems, including Hijri", () => {
    const doc = normalizeCV(MIXED_LANGUAGE_CV);
    const years = doc.experience.map((e) => e.dateRange?.startYear);
    expect(years.filter((y) => typeof y === "number").length).toBe(
      doc.experience.length,
    );
  });

  it("credits measurable results written in Arabic script", () => {
    const result = analyzeCV({ text: MIXED_LANGUAGE_CV });
    // A CV this quantified must not be told it has no measurable achievements.
    expect(result.findings.map((f) => f.id)).not.toContain(
      "achievement.no_metrics",
    );
    expect(result.overallScore).toBeGreaterThan(60);
  });

  it("still spots the generic Arabic soft skills in a Latin-heavy skills list", () => {
    const doc = normalizeCV(MIXED_LANGUAGE_CV);
    expect(doc.skills.some((s) => isGenericSkill(s))).toBe(true);
  });
});

describe("Arabic rewriting", () => {
  it("never leaves a placeholder inside the rewritten sentence", () => {
    const result = rewriteBullet("مسؤول عن تنسيق أنشطة المشاريع", "ar");
    expect(result.text).not.toContain("[");
    expect(result.text).not.toContain("]");
    expect(result.opportunity).not.toBeNull();
  });

  it("reports the missing metric as a separate opportunity, in Arabic", () => {
    const result = rewriteBullet("عملت على تحسين عمليات الفريق", "ar");
    expect(result.needsCandidateInput).toBe(true);
    expect(result.opportunity).toMatch(/[؀-ۿ]/);
  });

  it("asks for nothing when the bullet already carries a real number", () => {
    const result = rewriteBullet("خفضت التكاليف بنسبة ٣٥٪ خلال عام واحد", "ar");
    expect(result.opportunity).toBeNull();
    expect(result.needsCandidateInput).toBe(false);
  });

  it("keeps an Arabic summary that carries facts, and asks only for a metric", () => {
    const result = rewriteSummary(
      "مدير تسويق رقمي بخبرة ٨ سنوات في قطاع التجزئة.",
      "ar",
    );
    expect(result.text).toContain("مدير تسويق رقمي");
    expect(result.text).not.toContain("[");
  });
});
