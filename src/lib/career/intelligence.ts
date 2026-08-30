import { z } from "zod";

import { rewriteBullet } from "../analysis/rewrite";
import {
  countOwnershipSignals,
  hasMetric,
  isGenericSkill,
  isTechnicalSkill,
  startsWithWeakOpener,
} from "../analysis/signals";
import { normalizeForMatch, sameWords, wordCount } from "../analysis/text";

import {
  PRESENCE_LABELS,
  type CareerPresenceAnalysis,
  type PresenceDimensionId,
} from "./analysis";
import type { CareerProfile } from "./profile";
import { classifyLine, isUsableJobTitle } from "./sources/classify";
import { lineMatchesTerm, themeLabel, THEMES } from "./themes";

/**
 * The sales intelligence layer.
 *
 * Everything here is generated from the person's own evidence and carries a
 * pointer back to it. That is not a stylistic preference — it is the only way
 * a preview sent to a stranger can be defended if they read it closely, which
 * the good prospects always do.
 *
 * The four statements answer the four questions a prospect silently asks:
 * what am I already good at, what is wrong, what would fixing it be worth,
 * and what should I look like instead. Generic answers to any of them make
 * the whole page read as a mail merge, so each one is assembled from facts
 * specific to this person — their domain vocabulary, their own bullets, the
 * gap their own numbers produced.
 */

export const INTELLIGENCE_VERSION = "intelligence-1.0.0";

export const statementSchema = z.object({
  en: z.string().min(1),
  ar: z.string().min(1),
  /** Verbatim source text that supports this statement, when there is any. */
  evidence: z.string().nullable(),
});
export type Statement = z.infer<typeof statementSchema>;

export const headlineProposalSchema = z.object({
  current: z.string().nullable(),
  proposed: z.string().min(1),
  /**
   * Each part of the proposed headline with the evidence behind it. The
   * quality gate walks this; anything unsupported blocks publication.
   */
  components: z.array(
    z.object({
      text: z.string(),
      evidence: z.string(),
      kind: z.enum(["level", "role", "domain", "specialism"]),
    }),
  ),
  rationale: z.string(),
  rationaleAr: z.string(),
});
export type HeadlineProposal = z.infer<typeof headlineProposalSchema>;

export const transformationSchema = z.object({
  /** Verbatim from the source. Never edited, never trimmed. */
  current: z.string().min(1),
  proposed: z.string().min(1),
  section: z.string(),
  note: z.string().nullable(),
  noteAr: z.string().nullable(),
  /** The figure only they can supply, kept out of `proposed`. */
  opportunity: z.string().nullable(),
  opportunityAr: z.string().nullable(),
});
export type Transformation = z.infer<typeof transformationSchema>;

export const portfolioPreviewSchema = z.object({
  name: z.string().nullable(),
  title: z.string().nullable(),
  tagline: z.string().nullable(),
  location: z.string().nullable(),
  /** Section headings the portfolio would carry, with real counts. */
  sections: z.array(
    z.object({ label: z.string(), labelAr: z.string(), count: z.number().int() }),
  ),
  highlights: z.array(z.string()),
});
export type PortfolioPreview = z.infer<typeof portfolioPreviewSchema>;

export const careerIntelligenceSchema = z.object({
  strongestAdvantage: statementSchema,
  biggestProblem: statementSchema,
  highestValueOpportunity: statementSchema,
  headline: headlineProposalSchema,
  transformation: transformationSchema.nullable(),
  /** How many further improvements were identified but not shown. */
  additionalCount: z.number().int().min(0),
  /** Titles only — the locked list on the preview. */
  lockedOpportunities: z.array(
    z.object({ id: z.string(), label: z.string(), labelAr: z.string() }),
  ),
  portfolio: portfolioPreviewSchema,
  generatedBy: z.enum(["deterministic", "ai_assisted"]),
  version: z.string(),
});
export type CareerIntelligence = z.infer<typeof careerIntelligenceSchema>;

/* -------------------------------------------------------------------------- */
/* Headline                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Level words, and the titles that earn them.
 *
 * A level is only ever placed in a proposed headline when the person has
 * actually held a title carrying it. No amount of tenure or ownership
 * language promotes anyone here — inventing seniority is the fastest way to
 * make a preview worthless, because the one reader guaranteed to notice is
 * the person it describes.
 */
const LEVEL_TERMS: ReadonlyArray<{ term: string; label: string }> = [
  { term: "chief", label: "Chief" },
  { term: "vp", label: "VP" },
  { term: "vice president", label: "VP" },
  { term: "director", label: "Director" },
  { term: "head of", label: "Head of" },
  { term: "principal", label: "Principal" },
  { term: "lead", label: "Lead" },
  { term: "manager", label: "Manager" },
  { term: "senior", label: "Senior" },
];

/**
 * Builds a headline out of parts the evidence already contains.
 *
 * Shape: `<Level> <Role> | <Domain> | <Specialism>`. Every segment is
 * traceable, and a segment with no evidence is simply omitted rather than
 * filled with something plausible.
 */
export function buildHeadline(profile: CareerProfile): HeadlineProposal {
  const components: HeadlineProposal["components"] = [];

  /* --- Role, from a title they have actually held ------------------------
   *
   * Every candidate is classified before it is allowed anywhere near the
   * proposed headline. A parser working on a profile with no section
   * headings has to infer which line is the title, and when it infers wrong
   * the mistake lands here — in the largest text on the page, describing the
   * one reader guaranteed to know it is false. A real preview went out
   * proposing "Al Kharj | HR & talent", where Al Kharj is the governorate
   * she works in.
   *
   * So the rule is: prefer no title over a wrong title. A candidate that
   * classifies as a place, a competency, a section heading or undecidable
   * free text is skipped, and if that exhausts the list the headline is
   * built from the evidenced domain alone — which is truthful, if plainer.
   */
  const titleCandidates = [
    profile.identity.currentTitle,
    ...profile.experience.map((role) => role.title),
  ].filter((title): title is string => Boolean(title?.trim()));

  const titles = titleCandidates.filter((title) => isUsableJobTitle(title));

  const roleTitle = titles[0]?.trim() ?? null;

  // --- Level, only if a held title carries one ----------------------------
  const titleCorpus = normalizeForMatch(titles.join(" | "));
  const level = LEVEL_TERMS.find((entry) =>
    titleCorpus.includes(normalizeForMatch(entry.term)),
  );

  let roleSegment: string | null = null;
  if (roleTitle) {
    const roleNormalized = normalizeForMatch(roleTitle);
    const alreadyLevelled =
      level !== undefined && roleNormalized.includes(normalizeForMatch(level.term));

    roleSegment =
      level && !alreadyLevelled ? `${level.label} ${roleTitle}` : roleTitle;

    components.push({ text: roleTitle, evidence: roleTitle, kind: "role" });
    if (level && !alreadyLevelled) {
      const source = titles.find((title) =>
        normalizeForMatch(title).includes(normalizeForMatch(level.term)),
      );
      if (source) {
        components.push({ text: level.label, evidence: source, kind: "level" });
      } else {
        // No single title carries it after all — drop the level rather than
        // assert one. This is the guard that stops a "Senior" appearing on a
        // headline for someone who has never held a senior title.
        roleSegment = roleTitle;
      }
    }
  }

  // --- Domain, from themes the person's own vocabulary produced -----------
  const themeEntries = profile.inferred.careerThemes
    .map((label) => THEMES.find((theme) => theme.en === label))
    .filter((theme): theme is (typeof THEMES)[number] => Boolean(theme));

  // Whole-token matching, for the same reason `detectThemes` uses it: a
  // domain named in a headline is a claim about the person, and "soc" inside
  // "Social Media" is not evidence of security work.
  const corpus = profile.evidenceCorpus.map((line) => normalizeForMatch(line));
  const domainTheme = themeEntries.find((theme) =>
    theme.terms.some((term) =>
      corpus.some((line) => lineMatchesTerm(line, term)),
    ),
  );

  let domainSegment: string | null = null;
  if (domainTheme) {
    const matchedTerm = domainTheme.terms.find((term) =>
      corpus.some((line) => lineMatchesTerm(line, term)),
    );
    domainSegment = domainTheme.en;
    components.push({
      text: domainTheme.en,
      evidence: matchedTerm ?? domainTheme.en,
      kind: "domain",
    });
  }

  // --- Specialism, from the strongest corroborated skills -----------------
  const specialisms = profile.skills
    .filter(
      (skill) =>
        !isGenericSkill(skill.name) &&
        skill.mentions >= 2 &&
        skill.name.length <= 32,
    )
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 2);

  let specialismSegment: string | null = null;
  if (specialisms.length > 0) {
    specialismSegment = specialisms.map((skill) => skill.name).join(" & ");
    for (const skill of specialisms) {
      components.push({
        text: skill.name,
        evidence: skill.name,
        kind: "specialism",
      });
    }
  }

  const segments = [roleSegment, domainSegment, specialismSegment].filter(
    (segment): segment is string => Boolean(segment),
  );

  // Nothing at all to build from: say so rather than emit a template.
  const proposed =
    segments.length > 0
      ? segments.join(" | ")
      : (profile.positioning.headline?.trim() ?? "");

  /*
   * A person's own name is not a professional headline.
   *
   * When a paste has no section anchors the header parser can land the name
   * in the headline field, and it then propagates as the *proposed*
   * positioning — so the CV, the LinkedIn concept and the portfolio all
   * printed "Nouf Rashid" directly beneath "Nouf Rashid". Rejecting it here
   * is what makes the fallback chain below reach for the evidenced domain
   * instead.
   */
  const rawCurrent = profile.positioning.headline?.trim() ?? null;
  const nameFolded = profile.identity.name
    ? normalizeForMatch(profile.identity.name)
    : null;
  const current =
    rawCurrent && nameFolded && normalizeForMatch(rawCurrent) === nameFolded
      ? null
      : rawCurrent;

  const rationale = !current
    ? "There is no headline at present, so this is the first thing a reader " +
      "would see about this career."
    : segments.length >= 2
      ? "The current headline names the role. This version keeps the role and " +
        "adds the field and the specialism the experience already evidences — " +
        "which is what a reader is scanning for."
      : "This version tightens the existing wording without claiming anything " +
        "the experience does not already show.";

  const rationaleAr = !current
    ? "لا يوجد عنوان مهني حالياً، لذا هذا أول ما سيراه القارئ عن هذه المسيرة."
    : segments.length >= 2
      ? "العنوان الحالي يذكر الدور فقط. هذه الصيغة تُبقي الدور وتضيف المجال " +
        "والتخصص الذي تدعمه الخبرة فعلاً، وهو ما يبحث عنه القارئ."
      : "هذه الصيغة تشدّ الصياغة الحالية دون ادعاء أي شيء لا تُظهره الخبرة.";

  return headlineProposalSchema.parse({
    current,
    proposed: proposed || (current ?? "—"),
    components,
    rationale,
    rationaleAr,
  });
}

/* -------------------------------------------------------------------------- */
/* Before → after                                                             */
/* -------------------------------------------------------------------------- */

interface RankedBullet {
  text: string;
  section: string;
  weight: number;
}

/**
 * Every bullet worth transforming, strongest opportunity first.
 *
 * The ranking targets instructiveness rather than badness: a bullet that is
 * long, opens with a duty phrase and carries no result demonstrates the most
 * visible improvement, which is what makes the preview persuasive.
 */
function rankBullets(profile: CareerProfile): RankedBullet[] {
  const ranked: RankedBullet[] = [];

  for (const role of profile.experience) {
    for (const bullet of role.bullets) {
      const text = bullet.trim();
      if (wordCount(text) < 5) continue;

      const weight =
        (startsWithWeakOpener(text) ? 3 : 0) +
        (hasMetric(text) ? 0 : 2) +
        (wordCount(text) > 28 ? 1 : 0) +
        (countOwnershipSignals(text) > 0 ? 1 : 0);

      ranked.push({
        text,
        section: role.title ?? role.organization ?? "Experience",
        weight,
      });
    }
  }

  return ranked.sort((a, b) => b.weight - a.weight || b.text.length - a.text.length);
}

/**
 * The single strongest transformation, plus a count of the rest.
 *
 * One is shown in full and the remainder are locked. That is the commercial
 * design of the preview: enough to prove the work is real, not enough to be
 * the work.
 */
export function buildTransformation(profile: CareerProfile): {
  transformation: Transformation | null;
  additionalCount: number;
} {
  const ranked = rankBullets(profile);
  const language = profile.language === "ar" ? "ar" : "en";

  let chosen: Transformation | null = null;
  let improvable = 0;

  for (const candidate of ranked) {
    const rewritten = rewriteBullet(candidate.text, language);
    if (!rewritten.changed) continue;

    // A rewrite that changed nothing but the capital letter is not proof of
    // anything, and showing it as the headline transformation would undersell
    // the service more effectively than showing nothing.
    //
    // This is a hard requirement, not a preference. Accepting a candidate on
    // the strength of `opportunity` alone — as this did — renders a
    // before/after panel whose two halves are the same sentence, which is the
    // single most damaging thing this page can show: the reader concludes,
    // correctly, that nothing was done. A bullet still counts towards
    // `improvable` in that case; it just cannot be the one on display.
    const materiallyDifferent = !sameWords(rewritten.text, candidate.text);

    improvable += 1;

    if (!chosen && materiallyDifferent) {
      const arabicRewrite = rewriteBullet(candidate.text, "ar");
      chosen = {
        current: candidate.text,
        proposed: rewritten.text,
        section: candidate.section,
        note: rewritten.notes[0] ?? null,
        noteAr: arabicRewrite.notes[0] ?? null,
        opportunity: rewritten.opportunity,
        opportunityAr: arabicRewrite.opportunity,
      };
    }
  }

  return {
    transformation: chosen,
    additionalCount: Math.max(0, improvable - (chosen ? 1 : 0)),
  };
}

/* -------------------------------------------------------------------------- */
/* Statements                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The strongest thing this person already has.
 *
 * Preferring a real quantified achievement over a domain claim over tenure,
 * because the more specific the compliment the less it reads as flattery —
 * and flattery is the fastest way to lose a senior prospect.
 */
function buildAdvantage(profile: CareerProfile): Statement {
  const quantified = profile.achievements[0];
  const themes = profile.inferred.careerThemes;
  const years = profile.inferred.yearsExperience;

  if (themes.length >= 2) {
    const [first, second] = themes;
    return {
      en:
        `Your experience sits across ${first?.toLowerCase()} and ` +
        `${second?.toLowerCase()}, which is a combination far fewer people ` +
        `can evidence than claim.`,
      ar:
        `خبرتك تجمع بين ${themeLabel(first ?? "", "ar")} و${themeLabel(second ?? "", "ar")}، ` +
        `وهي تركيبة يدّعيها كثيرون ويستطيع إثباتها عدد أقل بكثير.`,
      evidence: themes.join(", "),
    };
  }

  if (quantified) {
    return {
      en:
        "You have already written down a result with a real number behind " +
        "it — most people in your field never do, and it is the single most " +
        "credible thing on your profile.",
      ar:
        "لديك بالفعل نتيجة مكتوبة برقم حقيقي — معظم من في مجالك لا يفعلون ذلك، " +
        "وهي أكثر عنصر موثوقية في ملفك.",
      evidence: quantified.text,
    };
  }

  if (themes.length === 1 && years !== null && years >= 4) {
    return {
      en:
        `${years} years concentrated in ${themes[0]?.toLowerCase()} is depth, ` +
        "not just tenure — and depth is what a specialist search is actually " +
        "filtering for.",
      ar:
        `${years} سنوات مركّزة في ${themeLabel(themes[0] ?? "", "ar")} تعني عمقاً ` +
        "لا مجرد أقدمية، والعمق هو ما تبحث عنه فعلاً عمليات التوظيف المتخصصة.",
      evidence: themes[0] ?? null,
    };
  }

  /*
   * The last resort deliberately says less.
   *
   * This previously spliced the strongest dimension's `reason` into the
   * sentence — but a dimension's reason explains what is *wrong* with it, so
   * the tile headed "what you already have" rendered "some of what makes the
   * profile verifiable is missing". Praising someone with a description of
   * their weakest point is worse than saying something plainer and true.
   */
  if (years !== null && years >= 2) {
    const rounded = Math.round(years);
    return {
      en:
        `${rounded} years of recorded experience is the foundation here. What ` +
        "it is missing is wording that makes that depth obvious in the first " +
        "few seconds someone spends on your profile.",
      ar:
        `${rounded} سنوات من الخبرة الموثّقة هي الأساس الموجود لديك. ما ينقصها ` +
        "صياغة تجعل هذا العمق واضحاً في الثواني الأولى التي يقضيها أحدهم في ملفك.",
      evidence: null,
    };
  }

  return {
    en:
      "Your experience carries more substance than the way it is currently " +
      "written communicates.",
    ar: "خبرتك تحمل مضموناً أكبر مما توصله صياغتها الحالية.",
    evidence: null,
  };
}

/** The most expensive single thing that is wrong. */
function buildProblem(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
): Statement {
  const weakest = [...analysis.dimensions]
    .filter((dimension) => dimension.max - dimension.score > 1)
    .sort(
      (a, b) => b.max - b.score - (a.max - a.score) || a.percentage - b.percentage,
    )[0];

  if (!weakest) {
    return {
      en:
        "Nothing is obviously broken. The remaining gains are refinements " +
        "rather than repairs, and it would be dishonest to tell you otherwise.",
      ar:
        "لا يوجد خلل واضح. ما تبقّى تحسينات دقيقة لا إصلاحات، ومن غير الصادق " +
        "أن نقول لك غير ذلك.",
      evidence: null,
    };
  }

  return {
    en: weakest.reason,
    ar: weakest.reasonAr,
    evidence: weakest.evidence,
  };
}

/**
 * What acting on it would be worth.
 *
 * Framed as the gap between strength and presentation, in the person's own
 * numbers, because that is the honest version of "you are underselling
 * yourself" and it is the sentence that sells the service.
 */
function buildOpportunity(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
): Statement {
  const { gap, strengthIndex, presentationIndex } = analysis;
  const level = profile.inferred.seniority;
  const theme = profile.inferred.careerThemes[0];

  if (gap >= 15) {
    const levelPhrase =
      level === "senior" || level === "lead" || level === "executive"
        ? "senior positioning"
        : "a stronger position than your current one";
    return {
      en:
        `Your experience reads at ${strengthIndex} out of 100 for actual ` +
        `career strength, and ${presentationIndex} for how well that comes ` +
        `across. That ${gap}-point gap is the whole opportunity: the material ` +
        `already supports ${levelPhrase}` +
        (theme ? ` in ${theme.toLowerCase()}` : "") +
        ", but the outcomes and scope are buried in the wording.",
      ar:
        `قوة مسيرتك الفعلية ${strengthIndex} من 100، بينما وضوح إيصالها ` +
        `${presentationIndex}. هذه الفجوة البالغة ${gap} نقطة هي الفرصة كاملة: ` +
        `المحتوى يدعم تموضعاً أقوى` +
        (theme ? ` في ${themeLabel(theme, "ar")}` : "") +
        "، لكن النتائج ونطاق العمل مدفونة في الصياغة.",
      evidence: null,
    };
  }

  if (gap >= 6) {
    return {
      en:
        `There is a ${gap}-point gap between what your experience is and how ` +
        "clearly it lands. It is not a rebuild — it is the difference between " +
        "a reader working it out and a reader seeing it immediately.",
      ar:
        `هناك فجوة قدرها ${gap} نقطة بين ما هي عليه خبرتك وبين وضوح وصولها. ` +
        "ليست إعادة بناء، بل الفرق بين قارئ يستنتج وقارئ يرى مباشرة.",
      evidence: null,
    };
  }

  const topOpportunity = analysis.opportunities[0];
  const label = topOpportunity ? PRESENCE_LABELS[topOpportunity] : null;

  return {
    en: label
      ? `Your positioning and your experience are already close to aligned. ` +
        `The remaining ground is in ${label.en.toLowerCase()} — worth doing, ` +
        `but you are not starting from behind.`
      : "Your positioning and your experience are already broadly aligned.",
    ar: label
      ? `تموضعك وخبرتك متقاربان بالفعل. ما تبقّى يتعلق بـ${label.ar} — يستحق ` +
        `العمل عليه، لكنك لا تبدأ من الخلف.`
      : "تموضعك وخبرتك متوافقان إلى حد كبير بالفعل.",
    evidence: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Portfolio preview                                                          */
/* -------------------------------------------------------------------------- */

/**
 * The data behind the miniature personal-site preview.
 *
 * Real counts and real content only. A portfolio mock showing "12 projects"
 * for someone with none would be the exact failure this product is built to
 * avoid, and it is also a worse sales tool: the persuasive thing is seeing
 * *their* material laid out well.
 */
export function buildPortfolioPreview(
  profile: CareerProfile,
): PortfolioPreview {
  const sections: PortfolioPreview["sections"] = [];

  if (profile.experience.length > 0) {
    sections.push({
      label: "Experience",
      labelAr: "الخبرات",
      count: profile.experience.length,
    });
  }
  if (profile.projects.length > 0) {
    sections.push({
      label: "Projects",
      labelAr: "المشاريع",
      count: profile.projects.length,
    });
  }
  if (profile.achievements.length > 0) {
    sections.push({
      label: "Achievements",
      labelAr: "الإنجازات",
      count: profile.achievements.length,
    });
  }
  if (profile.certifications.length > 0) {
    sections.push({
      label: "Certifications",
      labelAr: "الشهادات",
      count: profile.certifications.length,
    });
  }
  if (profile.skills.length > 0) {
    sections.push({
      label: "Skills",
      labelAr: "المهارات",
      count: profile.skills.length,
    });
  }

  // The tagline is the person's own words, shortened — never a slogan we
  // wrote for them.
  const about = profile.positioning.about?.trim();
  const tagline = about
    ? (about.split(/(?<=[.!؟?])\s+/)[0]?.trim().slice(0, 140) ?? null)
    : (profile.positioning.headline?.slice(0, 140) ?? null);

  const highlights = profile.skills
    .filter((skill) => isTechnicalSkill(skill.name) || skill.mentions >= 2)
    .slice(0, 6)
    .map((skill) => skill.name);

  return portfolioPreviewSchema.parse({
    name: profile.identity.nameConfirmed ? profile.identity.name : null,
    title: profile.identity.currentTitle,
    tagline,
    location: profile.identity.location,
    sections,
    highlights,
  });
}

/* -------------------------------------------------------------------------- */
/* Locked opportunities                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Titles only. The point of the locked list is to show the shape of the work
 * without doing it — a reader should be able to tell these are real findings
 * about them, and still have a reason to buy.
 */
function buildLockedOpportunities(
  analysis: CareerPresenceAnalysis,
): CareerIntelligence["lockedOpportunities"] {
  const LOCKED_LABELS: Record<
    PresenceDimensionId,
    { en: string; ar: string }
  > = {
    positioning: { en: "Positioning rewrite", ar: "إعادة صياغة التموضع" },
    experience_presentation: {
      en: "Experience rewritten as delivered work",
      ar: "إعادة كتابة الخبرات كإنجازات",
    },
    achievement_strength: {
      en: "Achievement visibility",
      ar: "إبراز الإنجازات",
    },
    search_visibility: { en: "Search keywords", ar: "كلمات البحث" },
    career_narrative: { en: "Career narrative", ar: "السرد المهني" },
    seniority_communication: {
      en: "Leadership positioning",
      ar: "إبراز مستوى القيادة",
    },
    credibility: { en: "Credibility signals", ar: "مؤشرات المصداقية" },
    profile_completeness: { en: "Profile completeness", ar: "اكتمال الملف" },
  };

  return analysis.opportunities.slice(0, 5).map((id) => ({
    id,
    label: LOCKED_LABELS[id].en,
    labelAr: LOCKED_LABELS[id].ar,
  }));
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export function generateIntelligence(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
): CareerIntelligence {
  const { transformation, additionalCount } = buildTransformation(profile);

  return careerIntelligenceSchema.parse({
    strongestAdvantage: buildAdvantage(profile),
    biggestProblem: buildProblem(profile, analysis),
    highestValueOpportunity: buildOpportunity(profile, analysis),
    headline: buildHeadline(profile),
    transformation,
    additionalCount,
    lockedOpportunities: buildLockedOpportunities(analysis),
    portfolio: buildPortfolioPreview(profile),
    generatedBy: "deterministic",
    version: INTELLIGENCE_VERSION,
  });
}


/* -------------------------------------------------------------------------- */
/* Render-time sanitising                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Strips segments from a stored headline that are not job titles.
 *
 * `buildHeadline` refuses bad candidates, but intelligence is *persisted*:
 * every preview generated before that guard existed still carries whatever
 * the parser produced at the time, and one of them proposed "Al Kharj | HR &
 * talent" to a prospect who lives in Al Kharj. Regenerating those records is
 * not possible — the raw pasted source is not retained — so the guard has to
 * apply on the way out as well as on the way in.
 *
 * Only removal happens here. Nothing is substituted, nothing is invented; if
 * every segment fails, the caller is told there is no usable positioning
 * rather than being handed a repaired-looking one.
 */
export function sanitizeHeadline(
  headline: HeadlineProposal,
  name?: string | null,
): HeadlineProposal {
  const nameFolded = name ? normalizeForMatch(name) : null;
  const segments = headline.proposed
    .split(/\s*\|\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  const kept = segments.filter((segment) => {
    if (nameFolded && normalizeForMatch(segment) === nameFolded) return false;
    const result = classifyLine(segment);
    if (result.classification === "location") return false;
    if (result.classification === "section_label") return false;
    if (result.classification === "work_arrangement") return false;
    if (result.classification === "skill_or_topic" && result.confidence >= 0.9) {
      return false;
    }
    return true;
  });

  if (kept.length === segments.length) return headline;

  return {
    ...headline,
    proposed: kept.join(" | "),
    components: headline.components.filter((component) =>
      kept.some((segment) => segment.includes(component.text)),
    ),
  };
}

/** The whole object, with its headline sanitised. */
export function sanitizeIntelligence(
  intelligence: CareerIntelligence,
  name?: string | null,
): CareerIntelligence {
  return {
    ...intelligence,
    headline: sanitizeHeadline(intelligence.headline, name),
    portfolio: {
      ...intelligence.portfolio,
      // Stored alongside the headline, and carrying the same mis-parse.
      title: isUsableJobTitle(intelligence.portfolio.title)
        ? intelligence.portfolio.title
        : null,
    },
  };
}
