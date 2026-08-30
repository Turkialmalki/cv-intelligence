import { z } from "zod";

import {
  countBusinessImpactSignals,
  countOwnershipSignals,
  hasMetric,
  isGenericSkill,
  isTechnicalSkill,
  startsWithStrongVerb,
  startsWithWeakOpener,
} from "../analysis/signals";
import { normalizeForMatch, wordCount } from "../analysis/text";

import type { CareerProfile } from "./profile";

/**
 * Career presence analysis.
 *
 * Deliberately not the ATS engine. That engine answers "will screening
 * software parse this document", which is the right question for a CV and the
 * wrong one entirely for a prospect who has not sent us a document. Reusing
 * its severities as sales intelligence would produce a preview that opens by
 * telling a senior professional their margins are wrong.
 *
 * The question here is different and commercially load-bearing: **is this
 * person better than their own positioning says they are?** That gap is the
 * whole product. Someone whose career is strong and whose presentation is
 * strong needs nothing from us, and should be told so. Someone with fifteen
 * years of platform work behind a headline reading "Software Engineer at
 * Acme" is leaving money on the table, and can be shown exactly where.
 *
 * Every dimension is a pure function of the profile. No randomness, no clock,
 * no model call — so the same profile always yields the same score, and the
 * operator can always answer "why 64?".
 */

export const PRESENCE_VERSION = "presence-1.0.0";

export const PRESENCE_DIMENSIONS = [
  "positioning",
  "experience_presentation",
  "achievement_strength",
  "search_visibility",
  "career_narrative",
  "seniority_communication",
  "credibility",
  "profile_completeness",
] as const;

export type PresenceDimensionId = (typeof PRESENCE_DIMENSIONS)[number];

/**
 * Weights, summing to 100.
 *
 * Positioning and experience presentation carry the most because they are
 * both the biggest lever on how a person is perceived and the thing we sell.
 * Completeness carries the least: a sparse profile is a symptom, not the
 * problem, and scoring it heavily would punish senior people who write little.
 */
export const PRESENCE_WEIGHTS: Record<PresenceDimensionId, number> = {
  positioning: 18,
  experience_presentation: 18,
  achievement_strength: 16,
  search_visibility: 12,
  career_narrative: 12,
  seniority_communication: 10,
  credibility: 8,
  profile_completeness: 6,
};

export const PRESENCE_LABELS: Record<
  PresenceDimensionId,
  { en: string; ar: string }
> = {
  positioning: { en: "Positioning", ar: "التموضع المهني" },
  experience_presentation: {
    en: "Experience presentation",
    ar: "عرض الخبرات",
  },
  achievement_strength: { en: "Achievement strength", ar: "قوة الإنجازات" },
  search_visibility: { en: "Search visibility", ar: "الظهور في البحث" },
  career_narrative: { en: "Career narrative", ar: "السرد المهني" },
  seniority_communication: {
    en: "Seniority communication",
    ar: "إيصال مستوى الأقدمية",
  },
  credibility: { en: "Credibility signals", ar: "مؤشرات المصداقية" },
  profile_completeness: { en: "Profile completeness", ar: "اكتمال الملف" },
};

export const presenceDimensionSchema = z.object({
  id: z.enum(PRESENCE_DIMENSIONS),
  score: z.number().min(0),
  max: z.number().positive(),
  percentage: z.number().min(0).max(100),
  label: z.string(),
  labelAr: z.string(),
  reason: z.string(),
  reasonAr: z.string(),
  /** Verbatim from the person's own profile, when something drove the score. */
  evidence: z.string().nullable(),
});
export type PresenceDimension = z.infer<typeof presenceDimensionSchema>;

export const PRESENCE_BANDS = ["emerging", "developing", "solid", "strong"] as const;
export type PresenceBand = (typeof PRESENCE_BANDS)[number];

export const careerPresenceSchema = z.object({
  score: z.number().int().min(0).max(100),
  band: z.enum(PRESENCE_BANDS),
  dimensions: z.array(presenceDimensionSchema),
  /**
   * What the career actually is, on the evidence: tenure, scope, credentials,
   * domain depth. Independent of how well any of it is written.
   */
  strengthIndex: z.number().int().min(0).max(100),
  /** How effectively that career is communicated. */
  presentationIndex: z.number().int().min(0).max(100),
  /** strengthIndex − presentationIndex. Positive means they are underselling. */
  gap: z.number().int(),
  /** Dimension ids with the most recoverable ground, strongest first. */
  opportunities: z.array(z.enum(PRESENCE_DIMENSIONS)),
  version: z.string(),
});
export type CareerPresenceAnalysis = z.infer<typeof careerPresenceSchema>;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function allBullets(profile: CareerProfile): string[] {
  return profile.experience.flatMap((role) => role.bullets);
}

function clamp(value: number, max: number): number {
  return Math.max(0, Math.min(max, value));
}

function pct(score: number, max: number): number {
  return max <= 0 ? 0 : Math.round((score / max) * 1000) / 10;
}

interface DimensionOutput {
  score: number;
  reason: string;
  reasonAr: string;
  evidence: string | null;
}

/* -------------------------------------------------------------------------- */
/* Dimensions                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Positioning: does the headline say what they do, for whom, at what level?
 *
 * A headline that repeats the job title is the single most common — and most
 * expensive — positioning failure. It is also the easiest thing to fix, which
 * is why it leads the preview.
 */
function scorePositioning(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.positioning;
  const headline = profile.positioning.headline?.trim() ?? "";

  if (!headline) {
    return {
      score: 0,
      reason:
        "There is no headline doing any work. The first line under a name is " +
        "the most-read text on any professional profile, and right now it is " +
        "saying nothing.",
      reasonAr:
        "لا يوجد عنوان مهني فعّال. السطر الأول تحت الاسم هو أكثر ما يُقرأ في " +
        "أي ملف مهني، وهو حالياً لا يقول شيئاً.",
      evidence: null,
    };
  }

  let score = max * 0.35; // A headline exists at all.
  const normalized = normalizeForMatch(headline);
  const words = wordCount(headline);

  // Does it go beyond the current job title?
  const title = profile.identity.currentTitle?.trim();
  const titleOnly =
    title !== undefined &&
    title !== null &&
    normalizeForMatch(title) === normalized;

  if (!titleOnly) score += max * 0.2;

  // Does it name a domain the evidence supports?
  const themeNamed = profile.inferred.careerThemes.some((theme) =>
    theme
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((token) => token.length > 3)
      .some((token) => normalized.includes(token)),
  );
  if (themeNamed) score += max * 0.2;

  // Structure — a segmented headline reads as deliberate positioning.
  if (/[|·•—]/.test(headline)) score += max * 0.1;

  // Enough substance to carry a claim, without being a paragraph.
  if (words >= 5 && words <= 22) score += max * 0.15;

  const reason = titleOnly
    ? "The headline repeats the job title and stops there. It tells a reader " +
      "the label, not the specialisation, the scope or the kind of work."
    : themeNamed
      ? "The headline goes beyond the job title and names the domain, which " +
        "is most of the way there."
      : "The headline says more than the job title, but does not name the " +
        "field the experience actually sits in.";

  const reasonAr = titleOnly
    ? "العنوان يكرر المسمى الوظيفي فقط، فيعطي القارئ التسمية دون التخصص أو " +
      "نطاق العمل."
    : themeNamed
      ? "العنوان يتجاوز المسمى الوظيفي ويذكر المجال، وهذا جيد إلى حد كبير."
      : "العنوان يقول أكثر من المسمى الوظيفي، لكنه لا يسمّي المجال الذي تقع " +
        "فيه الخبرة فعلياً.";

  return { score: clamp(score, max), reason, reasonAr, evidence: headline };
}

/**
 * Experience presentation: are roles described as delivered work, or as a
 * list of duties copied from a job posting?
 */
function scoreExperiencePresentation(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.experience_presentation;
  const bullets = allBullets(profile);

  if (bullets.length === 0) {
    const hasRoles = profile.experience.length > 0;
    return {
      score: hasRoles ? max * 0.1 : 0,
      reason: hasRoles
        ? "The roles are listed but never described. A reader can see where " +
          "this person worked and nothing about what they did there."
        : "There is no described work experience to read.",
      reasonAr: hasRoles
        ? "الأدوار مذكورة دون وصف. يرى القارئ أين عمل الشخص دون أن يعرف ماذا أنجز."
        : "لا توجد خبرة عملية موصوفة.",
      evidence: null,
    };
  }

  const weakOpeners = bullets.filter((bullet) => startsWithWeakOpener(bullet));
  const strongOpeners = bullets.filter((bullet) => startsWithStrongVerb(bullet));
  const wellSized = bullets.filter((bullet) => {
    const words = wordCount(bullet);
    return words >= 8 && words <= 32;
  });

  const strongRatio = strongOpeners.length / bullets.length;
  const weakRatio = weakOpeners.length / bullets.length;
  const sizeRatio = wellSized.length / bullets.length;

  // Roles carrying at least two described points read as substantive.
  const describedRoles = profile.experience.filter(
    (role) => role.bullets.length >= 2,
  ).length;
  const coverage =
    profile.experience.length > 0
      ? describedRoles / profile.experience.length
      : 0;

  const score =
    max * 0.35 * strongRatio +
    max * 0.25 * (1 - weakRatio) +
    max * 0.2 * sizeRatio +
    max * 0.2 * coverage;

  const reason =
    weakRatio >= 0.3
      ? `${weakOpeners.length} of ${bullets.length} descriptions open with a ` +
        "duty phrase like “responsible for”. That framing describes " +
        "a job description rather than a track record."
      : strongRatio >= 0.6
        ? "Most descriptions open with a concrete action, which is what a " +
          "reader needs to see delivered work rather than assigned duties."
        : "The descriptions are readable, but few of them open with an action " +
          "that shows what was actually delivered.";

  const reasonAr =
    weakRatio >= 0.3
      ? `${weakOpeners.length} من ${bullets.length} من الأوصاف تبدأ بصيغة ` +
        "«مسؤول عن»، وهي صيغة تصف الوصف الوظيفي لا الإنجاز الفعلي."
      : strongRatio >= 0.6
        ? "معظم الأوصاف تبدأ بفعل عمل واضح، وهو ما يحتاجه القارئ ليرى إنجازاً " +
          "لا مهمة موكلة."
        : "الأوصاف مقروءة، لكن قليلاً منها يبدأ بفعل يوضّح ما أُنجز فعلاً.";

  return {
    score: clamp(score, max),
    reason,
    reasonAr,
    evidence: weakOpeners[0] ?? bullets[0] ?? null,
  };
}

/**
 * Achievement strength: how much of the described work carries a result.
 *
 * Scored on the person's own words only. A bullet without a figure is not
 * penalised for being untrue — it is flagged as an unrealised opportunity,
 * which is a very different thing to say to a prospect.
 */
function scoreAchievementStrength(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.achievement_strength;
  const bullets = allBullets(profile);

  if (bullets.length === 0) {
    return {
      score: 0,
      reason: "There is no described work to carry a measurable result.",
      reasonAr: "لا يوجد عمل موصوف يمكن أن يحمل نتيجة قابلة للقياس.",
      evidence: null,
    };
  }

  const quantified = bullets.filter((bullet) => hasMetric(bullet));
  const ratio = quantified.length / bullets.length;

  // Impact vocabulary without a number is partial credit: it shows the person
  // thinks in outcomes even where they have not written the figure down.
  const impactful = bullets.filter(
    (bullet) => countBusinessImpactSignals(bullet) > 0,
  ).length;
  const impactRatio = impactful / bullets.length;

  const score = max * 0.75 * Math.min(1, ratio / 0.4) + max * 0.25 * impactRatio;

  const reason =
    quantified.length === 0
      ? `None of the ${bullets.length} described points carry a number. The ` +
        "work may well have produced results — none of them are visible."
      : ratio >= 0.4
        ? `${quantified.length} of ${bullets.length} points carry a measurable ` +
          "result, which is a genuinely strong ratio."
        : `${quantified.length} of ${bullets.length} points carry a number. ` +
          "The rest describe work whose result the reader has to guess at.";

  const reasonAr =
    quantified.length === 0
      ? `لا تحمل أيٌّ من النقاط الـ${bullets.length} رقماً. قد يكون العمل حقق ` +
        "نتائج فعلية، لكنها غير ظاهرة."
      : ratio >= 0.4
        ? `${quantified.length} من ${bullets.length} نقطة تحمل نتيجة قابلة ` +
          "للقياس، وهي نسبة قوية فعلاً."
        : `${quantified.length} من ${bullets.length} نقطة تحمل رقماً، وبقية ` +
          "النقاط تترك النتيجة لتخمين القارئ.";

  return {
    score: clamp(score, max),
    reason,
    reasonAr,
    evidence: quantified[0] ?? null,
  };
}

/**
 * Search visibility: would a recruiter filtering on this person's own field
 * actually surface them?
 */
function scoreSearchVisibility(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.search_visibility;

  const specific = profile.skills.filter(
    (skill) => !isGenericSkill(skill.name),
  );
  const technical = profile.skills.filter((skill) => isTechnicalSkill(skill.name));
  const reinforced = profile.skills.filter((skill) => skill.mentions >= 2);

  const breadth = Math.min(1, specific.length / 12);
  const depth = Math.min(1, technical.length / 6);
  const corroboration =
    profile.skills.length > 0
      ? reinforced.length / profile.skills.length
      : 0;

  // A headline carrying searchable terms is worth more than a long skills
  // list, because it is what search results actually display.
  const headline = normalizeForMatch(profile.positioning.headline ?? "");
  const headlineTerms = specific.filter((skill) =>
    headline.includes(normalizeForMatch(skill.name)),
  ).length;
  const headlineSignal = Math.min(1, headlineTerms / 2);

  const score =
    max * 0.3 * breadth +
    max * 0.25 * depth +
    max * 0.2 * corroboration +
    max * 0.25 * headlineSignal;

  const reason =
    profile.skills.length === 0
      ? "No skills are listed anywhere, so filtered searches will not return " +
        "this profile at all."
      : headlineTerms === 0
        ? `${specific.length} specific skills are listed, but none of them ` +
          "appear in the headline — which is the text search results show."
        : "The skills are specific and the headline carries some of them, " +
          "which is what makes a profile findable.";

  const reasonAr =
    profile.skills.length === 0
      ? "لا توجد مهارات مذكورة، لذا لن يظهر الملف في عمليات البحث المُصفّاة."
      : headlineTerms === 0
        ? `هناك ${specific.length} مهارة محددة، لكن لا شيء منها يظهر في ` +
          "العنوان المهني، وهو النص الذي تعرضه نتائج البحث."
        : "المهارات محددة والعنوان يحمل بعضها، وهو ما يجعل الملف قابلاً للاكتشاف.";

  return {
    score: clamp(score, max),
    reason,
    reasonAr,
    evidence: specific
      .slice(0, 5)
      .map((skill) => skill.name)
      .join(", ") || null,
  };
}

/**
 * Career narrative: does the sequence of roles read as a direction?
 */
function scoreCareerNarrative(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.career_narrative;
  const roles = profile.experience;

  if (roles.length === 0) {
    return {
      score: 0,
      reason: "There is no role history to read a direction from.",
      reasonAr: "لا يوجد تاريخ وظيفي يمكن استنتاج اتجاه منه.",
      evidence: null,
    };
  }

  const dated = roles.filter((role) => role.startYear !== null);
  const datedRatio = dated.length / roles.length;

  // A single coherent domain across several roles reads as a specialist; five
  // unrelated domains read as drift. Neither is a fault — but only one of them
  // is being communicated.
  const themeCount = profile.inferred.careerThemes.length;
  const coherence = themeCount === 0 ? 0.3 : themeCount <= 3 ? 1 : 0.6;

  // Is there a summary tying the roles together?
  const hasNarrative = Boolean(profile.positioning.about?.trim());

  const continuity = hasChronologicalGaps(dated) ? 0.6 : 1;

  const score =
    max * 0.3 * datedRatio +
    max * 0.3 * coherence +
    max * 0.25 * (hasNarrative ? 1 : 0) +
    max * 0.15 * continuity;

  const reason = !hasNarrative
    ? "There is no summary tying the roles together, so the reader has to " +
      "assemble the story themselves from a list of jobs."
    : datedRatio < 0.6
      ? "Several roles carry no dates, which makes the progression hard to " +
        "follow and invites the wrong assumptions."
      : "The roles read as a coherent direction rather than a list of jobs.";

  const reasonAr = !hasNarrative
    ? "لا يوجد ملخص يربط الأدوار ببعضها، فيضطر القارئ لتجميع القصة بنفسه من " +
      "قائمة وظائف."
    : datedRatio < 0.6
      ? "عدة أدوار بلا تواريخ، ما يجعل التدرّج صعب التتبع ويفتح باب الافتراضات الخاطئة."
      : "الأدوار تُقرأ كاتجاه متماسك لا كقائمة وظائف.";

  return {
    score: clamp(score, max),
    reason,
    reasonAr,
    evidence: profile.inferred.careerThemes.join(" · ") || null,
  };
}

function hasChronologicalGaps(
  dated: readonly CareerProfile["experience"][number][],
): boolean {
  const sorted = [...dated]
    .filter((role) => role.startYear !== null)
    .sort((a, b) => (a.startYear ?? 0) - (b.startYear ?? 0));

  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (!previous || !current) continue;
    const previousEnd = previous.isCurrent
      ? new Date().getFullYear()
      : previous.endYear;
    if (previousEnd === null || current.startYear === null) continue;
    if (current.startYear - previousEnd > 1) return true;
  }
  return false;
}

/**
 * Seniority communication: does the presentation carry the level the
 * evidence supports?
 *
 * This is the dimension that finds the underseller. Someone with ownership
 * language all over their bullets and a headline that says "Engineer" is
 * being read a level below where they operate.
 */
function scoreSeniorityCommunication(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.seniority_communication;
  const bullets = allBullets(profile);

  const ownership = bullets.filter(
    (bullet) => countOwnershipSignals(bullet) > 0,
  ).length;
  const ownershipRatio =
    bullets.length > 0 ? ownership / bullets.length : 0;

  const headline = normalizeForMatch(profile.positioning.headline ?? "");
  const LEVEL_TERMS = [
    "senior", "lead", "principal", "head", "manager", "director", "chief",
    "vp", "founder", "architect",
  ];
  const headlineCarriesLevel = LEVEL_TERMS.some((term) => headline.includes(term));

  const seniority = profile.inferred.seniority;
  const isSeniorByEvidence =
    seniority === "senior" || seniority === "lead" || seniority === "executive";

  // Full credit when the presentation matches the evidence in either
  // direction. The failure is a mismatch, not a level.
  let score: number;
  let reason: string;
  let reasonAr: string;

  if (isSeniorByEvidence && !headlineCarriesLevel) {
    score = max * 0.3 + max * 0.2 * ownershipRatio;
    reason =
      "The experience shows scope and ownership, but nothing in the " +
      "positioning communicates the level it was operating at.";
    reasonAr =
      "الخبرة تُظهر نطاقاً ومسؤولية، لكن لا شيء في التموضع يوصل المستوى الذي " +
      "كان يعمل عنده.";
  } else if (isSeniorByEvidence && headlineCarriesLevel) {
    score = max * 0.75 + max * 0.25 * ownershipRatio;
    reason =
      "The stated level and the evidence behind it line up, which is what " +
      "makes a seniority claim credible.";
    reasonAr =
      "المستوى المعلن والأدلة التي تدعمه متوافقان، وهذا ما يجعل ادعاء الأقدمية موثوقاً.";
  } else if (!isSeniorByEvidence && headlineCarriesLevel) {
    score = max * 0.5;
    reason =
      "The positioning claims a level the described work does not yet " +
      "demonstrate. That gap is what an experienced reader notices first.";
    reasonAr =
      "التموضع يدّعي مستوى لا يُظهره العمل الموصوف بعد، وهذه الفجوة أول ما " +
      "يلاحظه القارئ الخبير.";
  } else {
    score = max * 0.55 + max * 0.3 * ownershipRatio;
    reason =
      "The level implied by the positioning is consistent with the experience " +
      "described.";
    reasonAr = "المستوى الذي يوحي به التموضع متسق مع الخبرة الموصوفة.";
  }

  return {
    score: clamp(score, max),
    reason,
    reasonAr,
    evidence:
      bullets.find((bullet) => countOwnershipSignals(bullet) > 0) ?? null,
  };
}

/** Credibility: the things that make a claim checkable. */
function scoreCredibility(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.credibility;

  const namedEmployers = profile.experience.filter(
    (role) => role.organization !== null,
  ).length;
  const employerRatio =
    profile.experience.length > 0
      ? namedEmployers / profile.experience.length
      : 0;

  const hasEducation = profile.education.length > 0;
  const hasCertifications = profile.certifications.length > 0;
  const datedRoles = profile.experience.filter(
    (role) => role.startYear !== null,
  ).length;
  const dateRatio =
    profile.experience.length > 0
      ? datedRoles / profile.experience.length
      : 0;

  const score =
    max * 0.35 * employerRatio +
    max * 0.25 * dateRatio +
    max * 0.25 * (hasEducation ? 1 : 0) +
    max * 0.15 * (hasCertifications ? 1 : 0);

  const missing: string[] = [];
  if (employerRatio < 0.8) missing.push("employer names");
  if (dateRatio < 0.8) missing.push("dates");
  if (!hasEducation) missing.push("education");
  if (!hasCertifications) missing.push("certifications");

  const reason =
    missing.length === 0
      ? "Employers, dates and credentials are all present, which is what lets " +
        "a reader take the rest at face value."
      : `Some of what makes a profile checkable is missing: ${missing.join(", ")}.`;

  const reasonAr =
    missing.length === 0
      ? "جهات العمل والتواريخ والمؤهلات كلها موجودة، وهو ما يجعل القارئ يثق " +
        "ببقية المحتوى."
      : "بعض ما يجعل الملف قابلاً للتحقق غير موجود.";

  return { score: clamp(score, max), reason, reasonAr, evidence: null };
}

/** Completeness: is anything a reader expects simply absent? */
function scoreProfileCompleteness(profile: CareerProfile): DimensionOutput {
  const max = PRESENCE_WEIGHTS.profile_completeness;

  const present = [
    Boolean(profile.positioning.headline),
    Boolean(profile.positioning.about),
    profile.experience.length > 0,
    profile.skills.length >= 3,
    profile.education.length > 0,
    profile.certifications.length > 0 || profile.projects.length > 0,
  ];

  const filled = present.filter(Boolean).length;
  const score = (max * filled) / present.length;

  const reason =
    filled === present.length
      ? "Every section a reader looks for is filled in."
      : `${present.length - filled} of the sections a reader looks for are empty.`;
  const reasonAr =
    filled === present.length
      ? "كل الأقسام التي يبحث عنها القارئ مكتملة."
      : `${present.length - filled} من الأقسام التي يبحث عنها القارئ فارغة.`;

  return { score: clamp(score, max), reason, reasonAr, evidence: null };
}

/* -------------------------------------------------------------------------- */
/* Strength vs presentation                                                   */
/* -------------------------------------------------------------------------- */

/**
 * What the career actually is, independent of how it reads.
 *
 * Tenure, level, scope of ownership, domain depth and credentials. Crucially
 * this does not look at wording quality at all — that is the other index —
 * so the difference between them is meaningful rather than circular.
 */
export function computeStrengthIndex(profile: CareerProfile): number {
  const years = profile.inferred.yearsExperience ?? 0;
  const tenure = Math.min(1, years / 12);

  const LEVEL_SCORE: Record<CareerProfile["inferred"]["seniority"], number> = {
    entry: 0.2,
    mid: 0.45,
    senior: 0.7,
    lead: 0.85,
    executive: 1,
    unknown: 0.35,
  };
  const level = LEVEL_SCORE[profile.inferred.seniority];

  const bullets = allBullets(profile);
  const ownership =
    bullets.length > 0
      ? Math.min(
          1,
          bullets.filter((bullet) => countOwnershipSignals(bullet) > 0).length /
            Math.max(3, bullets.length * 0.3),
        )
      : 0;

  const domainDepth = Math.min(1, profile.inferred.careerThemes.length / 2);

  const credentials = Math.min(
    1,
    (profile.certifications.length > 0 ? 0.5 : 0) +
      (profile.education.length > 0 ? 0.5 : 0),
  );

  const roleCount = Math.min(1, profile.experience.length / 4);

  const raw =
    tenure * 0.28 +
    level * 0.26 +
    ownership * 0.18 +
    domainDepth * 0.12 +
    credentials * 0.08 +
    roleCount * 0.08;

  return Math.round(raw * 100);
}

/**
 * How well that career is communicated.
 *
 * The presentation-facing dimensions only, renormalised to 100. Kept separate
 * from the headline score so the gap compares like with like.
 */
export function computePresentationIndex(
  dimensions: readonly PresenceDimension[],
): number {
  const PRESENTATION_DIMENSIONS: PresenceDimensionId[] = [
    "positioning",
    "experience_presentation",
    "achievement_strength",
    "search_visibility",
    "seniority_communication",
  ];

  const relevant = dimensions.filter((dimension) =>
    PRESENTATION_DIMENSIONS.includes(dimension.id),
  );
  const score = relevant.reduce((sum, dimension) => sum + dimension.score, 0);
  const max = relevant.reduce((sum, dimension) => sum + dimension.max, 0);

  return max <= 0 ? 0 : Math.round((score / max) * 100);
}

export function bandFor(score: number): PresenceBand {
  if (score >= 78) return "strong";
  if (score >= 60) return "solid";
  if (score >= 42) return "developing";
  return "emerging";
}

export const BAND_LABELS: Record<PresenceBand, { en: string; ar: string }> = {
  emerging: { en: "Emerging", ar: "في البداية" },
  developing: { en: "Developing", ar: "قيد التطوير" },
  solid: { en: "Solid", ar: "جيد" },
  strong: { en: "Strong", ar: "قوي" },
};

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export function analyzeCareerPresence(
  profile: CareerProfile,
): CareerPresenceAnalysis {
  const outputs: Array<{ id: PresenceDimensionId; output: DimensionOutput }> = [
    { id: "positioning", output: scorePositioning(profile) },
    {
      id: "experience_presentation",
      output: scoreExperiencePresentation(profile),
    },
    { id: "achievement_strength", output: scoreAchievementStrength(profile) },
    { id: "search_visibility", output: scoreSearchVisibility(profile) },
    { id: "career_narrative", output: scoreCareerNarrative(profile) },
    {
      id: "seniority_communication",
      output: scoreSeniorityCommunication(profile),
    },
    { id: "credibility", output: scoreCredibility(profile) },
    { id: "profile_completeness", output: scoreProfileCompleteness(profile) },
  ];

  const dimensions: PresenceDimension[] = outputs.map(({ id, output }) => {
    const max = PRESENCE_WEIGHTS[id];
    const score = Math.round(clamp(output.score, max) * 10) / 10;
    return {
      id,
      score,
      max,
      percentage: pct(score, max),
      label: PRESENCE_LABELS[id].en,
      labelAr: PRESENCE_LABELS[id].ar,
      reason: output.reason,
      reasonAr: output.reasonAr,
      evidence: output.evidence,
    };
  });

  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(dimensions.reduce((sum, dimension) => sum + dimension.score, 0)),
    ),
  );

  const strengthIndex = computeStrengthIndex(profile);
  const presentationIndex = computePresentationIndex(dimensions);

  // Biggest recoverable ground first, weighted by how much the dimension is
  // worth — a dimension worth 18 points sitting at 30% is a bigger commercial
  // opportunity than one worth 6 points sitting at 0%.
  const opportunities = [...dimensions]
    .map((dimension) => ({
      id: dimension.id,
      recoverable: dimension.max - dimension.score,
    }))
    .sort((a, b) => b.recoverable - a.recoverable)
    .filter((entry) => entry.recoverable > 1)
    .map((entry) => entry.id);

  return careerPresenceSchema.parse({
    score,
    band: bandFor(score),
    dimensions,
    strengthIndex,
    presentationIndex,
    gap: strengthIndex - presentationIndex,
    opportunities,
    version: PRESENCE_VERSION,
  });
}
