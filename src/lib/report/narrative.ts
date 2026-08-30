import { CATEGORY_LABELS } from "../analysis/config";
import type {
  AnalysisResult,
  Category,
  ComparisonLine,
  Finding,
} from "../analysis/schema";
import { PACKAGE_IDS, type PackageId } from "../packages/ids";

/**
 * The narrative layer.
 *
 * The scoring engine answers "what is wrong". This module answers "what does
 * that mean for you", which is the part a candidate actually reads. It is
 * pure and deterministic, derived entirely from a stored `AnalysisResult`, so
 * a report renders identically today and in six months without re-parsing the
 * original document.
 *
 * The honesty rules from the engine carry through unchanged. Nothing here
 * invents an achievement, a number, a responsibility or an outcome. Every
 * sentence is either a restatement of a detected finding or a statement about
 * the document itself.
 */

export interface Bilingual {
  en: string;
  ar: string;
}

/* -------------------------------------------------------------------------- */
/* Potential breakdown                                                        */
/* -------------------------------------------------------------------------- */

export interface PotentialGain {
  category: Category;
  label: Bilingual;
  points: number;
}

/**
 * Attributes the gap between the current and potential score to the
 * categories that produced it.
 *
 * The engine computes the potential score globally, with damping. Splitting
 * it back out per category has to reproduce that total exactly — a list of
 * gains that does not add up to the headline number would (rightly) read as
 * made up. So the raw addressable deductions are used as weights and the
 * rounding remainder is pushed onto the largest contributor.
 */
export function buildPotentialGains(result: AnalysisResult): PotentialGain[] {
  const headroom = result.potentialScore - result.overallScore;
  if (headroom <= 0) return [];

  const weightByCategory = new Map<Category, number>();
  for (const finding of result.findings) {
    if (!finding.addressable || finding.severity === "positive") continue;
    if (finding.deduction <= 0) continue;
    weightByCategory.set(
      finding.category,
      (weightByCategory.get(finding.category) ?? 0) + finding.deduction,
    );
  }

  const totalWeight = [...weightByCategory.values()].reduce((a, b) => a + b, 0);
  if (totalWeight <= 0) return [];

  const scaled = [...weightByCategory.entries()]
    .map(([category, weight]) => ({
      category,
      exact: (weight / totalWeight) * headroom,
    }))
    .sort((a, b) => b.exact - a.exact);

  const gains = scaled.map((entry) => ({
    category: entry.category,
    points: Math.floor(entry.exact),
  }));

  // Distribute the rounding remainder to the largest contributors first, so
  // the visible list sums to `headroom` precisely.
  let remainder = headroom - gains.reduce((sum, g) => sum + g.points, 0);
  for (let i = 0; remainder > 0 && i < gains.length; i += 1) {
    const gain = gains[i];
    if (!gain) break;
    gain.points += 1;
    remainder -= 1;
  }

  return gains
    .filter((g) => g.points > 0)
    .map((g) => ({
      category: g.category,
      label: {
        en: CATEGORY_LABELS[g.category].en,
        ar: CATEGORY_LABELS[g.category].ar,
      },
      points: g.points,
    }));
}

/* -------------------------------------------------------------------------- */
/* Top findings                                                               */
/* -------------------------------------------------------------------------- */

export interface HeadlineFinding {
  id: string;
  rank: number;
  title: string;
  description: string;
  evidence: string | null;
  recommendation: string;
  category: Category;
  severity: Finding["severity"];
}

/**
 * The three insights the report opens with.
 *
 * Ordered by how much they cost, not by how alarming they sound — the whole
 * argument of the page is that these three are worth money, so they have to
 * be the three with the largest recoverable deductions.
 */
export function buildHeadlineFindings(
  result: AnalysisResult,
  limit = 3,
): HeadlineFinding[] {
  return result.findings
    .filter(
      (f) => f.severity !== "positive" && f.addressable && f.deduction > 0,
    )
    .sort((a, b) => b.deduction - a.deduction || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((finding, index) => ({
      id: finding.id,
      rank: index + 1,
      title: finding.title,
      description: finding.description,
      evidence: finding.evidence,
      recommendation: finding.recommendation,
      category: finding.category,
      severity: finding.severity,
    }));
}

/* -------------------------------------------------------------------------- */
/* Positioning                                                                */
/* -------------------------------------------------------------------------- */

export interface Positioning {
  current: Bilingual;
  stronger: Bilingual;
}

function categoryPercentage(result: AnalysisResult, category: Category): number {
  return result.categories.find((c) => c.category === category)?.percentage ?? 0;
}

/**
 * How the document currently reads, and how it could read.
 *
 * This is positioning analysis of the text, not a claim about what any
 * recruiter will think. The wording avoids asserting anything about the
 * candidate's actual seniority or ability — only about what the document
 * currently makes visible.
 */
export function buildPositioning(
  result: AnalysisResult,
  targetRole: string | null,
): Positioning {
  const achievements = categoryPercentage(result, "achievement_strength");
  const impact = categoryPercentage(result, "professional_impact");
  const experience = categoryPercentage(result, "experience_quality");
  const role = targetRole?.trim() || null;

  const roleEn = role ? `roles like ${role}` : "senior roles in your field";
  const roleAr = role ? `أدوار مثل ${role}` : "أدوار متقدمة في مجالك";

  const weakest = Math.min(achievements, impact);

  const currentEn =
    weakest < 55
      ? `Your background appears relevant to ${roleEn}, but the document currently emphasises responsibilities more strongly than ownership and outcomes. A reader learns what you were involved in before they learn what changed because of you.`
      : experience < 60
        ? `Your experience is present and relevant to ${roleEn}, but it is spread across the document rather than structured, so the strongest parts take effort to find.`
        : `Your CV already reads as credible for ${roleEn}. What is missing is emphasis: the strongest evidence is there, but it sits at the same weight as everything else.`;

  const currentAr =
    weakest < 55
      ? `خلفيتك تبدو مناسبة لـ${roleAr}، لكن المستند حالياً يركّز على المهام أكثر من تركيزه على المسؤولية والنتائج. القارئ يعرف ما شاركت فيه قبل أن يعرف ما الذي تغيّر بسببك.`
      : experience < 60
        ? `خبرتك موجودة ومناسبة لـ${roleAr}، لكنها موزّعة في المستند بدل أن تكون مُنظّمة، فيحتاج القارئ إلى جهد ليصل إلى أقوى ما فيها.`
        : `سيرتك تُقرأ فعلاً كسيرة مقنعة لـ${roleAr}. الناقص هو الإبراز: أقوى الأدلة موجودة، لكنها بنفس وزن بقية المحتوى.`;

  const strongerEn = role
    ? `The same experience, positioned for ${role}: ownership stated before activity, outcomes attached to the work you already did, and the scope of what you handled visible in the first few lines.`
    : `The same experience, positioned deliberately: ownership stated before activity, outcomes attached to the work you already did, and the scope of what you handled visible in the first few lines.`;

  const strongerAr = role
    ? `نفس الخبرة، لكن بتموضع يناسب ${role}: المسؤولية قبل النشاط، والنتائج مرتبطة بالعمل الذي أنجزته فعلاً، ونطاق ما أدرته واضح في أول سطور.`
    : `نفس الخبرة، لكن بتموضع مقصود: المسؤولية قبل النشاط، والنتائج مرتبطة بالعمل الذي أنجزته فعلاً، ونطاق ما أدرته واضح في أول سطور.`;

  return {
    current: { en: currentEn, ar: currentAr },
    stronger: { en: strongerEn, ar: strongerAr },
  };
}

/* -------------------------------------------------------------------------- */
/* Gap analysis                                                               */
/* -------------------------------------------------------------------------- */

export interface GapAnalysis {
  /** What the document currently foregrounds. */
  current: string[];
  /** What the target role expects to see foregrounded. */
  target: string[];
  /** True when the lists come from a real job description or target role. */
  roleSpecific: boolean;
}

const GENERIC_CURRENT_THEMES = [
  "Task execution",
  "Day-to-day responsibilities",
  "General coordination",
];

const GENERIC_TARGET_THEMES = [
  "Ownership",
  "Measurable outcomes",
  "Scope and scale",
  "Stakeholder leadership",
];

/**
 * The two-column positioning gap.
 *
 * When a job description or target role was supplied, both columns come from
 * the job-match engine and are therefore specific. Without one, the columns
 * fall back to generic themes and `roleSpecific` is false so the UI can label
 * them honestly rather than implying a match that was never computed.
 */
export function buildGapAnalysis(result: AnalysisResult): GapAnalysis {
  const match = result.jobMatch;

  if (match && (match.matchedKeywords.length > 0 || match.missingKeywords.length > 0)) {
    const current = [...match.matchedSkills, ...match.matchedKeywords]
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .slice(0, 6);
    const target = [...match.missingSkills, ...match.missingKeywords]
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .slice(0, 6);

    if (target.length > 0) {
      return {
        current: current.length > 0 ? current : GENERIC_CURRENT_THEMES,
        target,
        roleSpecific: true,
      };
    }
  }

  return {
    current: GENERIC_CURRENT_THEMES,
    target: GENERIC_TARGET_THEMES,
    roleSpecific: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Recommendation                                                             */
/* -------------------------------------------------------------------------- */

export interface Recommendation {
  /**
   * Wide enough to hold an admin's manual choice, which may be any tier.
   * What the *engine* may choose is narrower — see
   * {@link AutoRecommendedPackageId}.
   */
  packageId: PackageId;
  body: Bilingual;
}

/**
 * The tiers a CV analysis is allowed to recommend on its own.
 *
 * Career Presence is excluded by construction rather than by convention. A CV
 * cannot evidence that someone's LinkedIn or wider professional presence needs
 * work — that information is not in the document — so recommending it from CV
 * signals alone would be inferring a need from evidence that cannot support
 * it. The tier is still sold and still rendered on the report; it is reachable
 * only through an admin override, by someone who has actually looked at the
 * candidate's profile.
 */
export type AutoRecommendedPackageId = Exclude<PackageId, "career_presence">;

export interface AutoRecommendation extends Recommendation {
  packageId: AutoRecommendedPackageId;
}

/**
 * Which service this particular CV actually needs.
 *
 * The recommendation follows the diagnosis rather than the price list: a CV
 * that is already strong is told so and pointed at the cheapest tier, because
 * recommending a full rewrite to someone who does not need one is the fastest
 * way to lose the sale and the reputation with it.
 *
 * TODO(calibration): this gate is known to be too restrictive and is being
 * held deliberately, not overlooked. Measured against 17 real CVs
 * (`npm run qa:shadow`), it recommended Full Transformation to 17 of 17 and
 * Intelligence Review to none — the 99 SAR tier was unreachable, because
 * 100% of those CVs carried at least one `critical` finding. The Stage 1
 * severity corrections (achievement.no_measurable_results, missing
 * education/skills/summary) address the misclassification that caused it.
 * A replacement gate keyed on rewrite *need* rather than severity is
 * implemented and measured as Policy D in `scripts/qa/shadow.ts`, and is
 * held until an independent real-world cohort is available — six of those
 * seventeen CVs were variants of a single candidate's résumé, and none was
 * Arabic-language. Do not adopt Policy D on the current sample.
 */
export function buildRecommendation(
  result: AnalysisResult,
  targetRole: string | null,
): AutoRecommendation {
  const criticalCount = result.findings.filter(
    (f) => f.severity === "critical",
  ).length;
  const highCount = result.findings.filter((f) => f.severity === "high").length;
  const structural =
    categoryPercentage(result, "ats_parseability") < 60 ||
    categoryPercentage(result, "structure") < 55;

  const role = targetRole?.trim();
  const roleClauseEn = role ? ` for ${role}` : "";
  const roleClauseAr = role ? ` لدور ${role}` : "";

  if (result.overallScore >= 80 && criticalCount === 0 && highCount <= 1) {
    return {
      packageId: "intelligence_review",
      body: {
        en: `Your CV does not need rebuilding. It already communicates your experience clearly${roleClauseEn}, and the remaining gap is refinement rather than repair — sharper achievement wording and tighter keyword coverage. The review tier gives you the full breakdown and a prioritised action plan you can apply yourself.`,
        ar: `سيرتك لا تحتاج إعادة بناء. هي بالفعل توصل خبرتك بوضوح${roleClauseAr}، وما تبقّى تحسين وليس إصلاح — صياغة أدق للإنجازات وتغطية أفضل للكلمات المفتاحية. باقة المراجعة تعطيك التحليل الكامل وخطة أولويات تنفّذها بنفسك.`,
      },
    };
  }

  if (result.overallScore < 55 || criticalCount >= 2 || structural) {
    return {
      packageId: "full_transformation",
      body: {
        en: `Your current CV needs more than formatting. The experience in it is valuable, but the structure is hiding a large part of it${roleClauseEn} — which is why I would recommend a full rewrite rather than a list of edits. The rebuild works from your existing content; nothing is invented.`,
        ar: `سيرتك الحالية تحتاج أكثر من تعديل شكلي. الخبرة الموجودة فيها ذات قيمة، لكن الهيكل يخفي جزءاً كبيراً منها${roleClauseAr} — ولهذا أوصي بإعادة كتابة كاملة بدل قائمة تعديلات. إعادة البناء تعتمد على محتواك الحالي، ولا يُضاف أي شيء غير حقيقي.`,
      },
    };
  }

  return {
    packageId: "full_transformation",
    body: {
      en: `You do not need to rebuild your entire professional story. The biggest opportunity${roleClauseEn} is restructuring how your achievements are stated, strengthening how your seniority is positioned, and closing the keyword gap. That is exactly what the transformation tier covers.`,
      ar: `لا تحتاج إلى إعادة بناء قصتك المهنية بالكامل. أكبر فرصة${roleClauseAr} هي إعادة ترتيب طريقة عرض إنجازاتك، وتقوية تموضع مستواك المهني، وسدّ فجوة الكلمات المفتاحية. وهذا بالضبط ما تغطيه باقة إعادة البناء.`,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Transformation preview                                                     */
/* -------------------------------------------------------------------------- */

export interface TransformationPreview {
  /** Shown in full — the proof that the rewrite is real. */
  unlocked: ComparisonLine[];
  /** Shown as locked cards, with the original visible and the rewrite hidden. */
  locked: ComparisonLine[];
}

/**
 * Splits the before/after set into the free proof and the paid remainder.
 *
 * The unlocked example is genuinely complete, and the locked cards still show
 * the candidate's own "before" line — what is withheld is the work, not the
 * diagnosis. Blurring a problem the report has already named would undermine
 * the credibility the rest of the page just earned.
 */
export function buildTransformationPreview(
  result: AnalysisResult,
  freeCount = 1,
): TransformationPreview {
  const lines = result.comparison;
  return {
    unlocked: lines.slice(0, freeCount),
    locked: lines.slice(freeCount, freeCount + 4),
  };
}

/* -------------------------------------------------------------------------- */
/* Assembly                                                                   */
/* -------------------------------------------------------------------------- */

export interface ReportNarrative {
  potentialGains: PotentialGain[];
  headlineFindings: HeadlineFinding[];
  positioning: Positioning;
  gap: GapAnalysis;
  recommendation: Recommendation;
  transformation: TransformationPreview;
  /** Inclusive range shown as the potential, never a single promised number. */
  potentialRange: { low: number; high: number };
}

/**
 * The potential is shown as a band rather than a point value.
 *
 * The engine's figure is an estimate, and printing "87" implies a precision
 * that does not exist. A band communicates the same upside without the
 * false precision, and the label always says "estimated".
 */
export function potentialRange(result: AnalysisResult): {
  low: number;
  high: number;
} {
  const headroom = result.potentialScore - result.overallScore;
  if (headroom <= 0) {
    return { low: result.overallScore, high: result.overallScore };
  }
  const spread = Math.max(2, Math.round(headroom * 0.18));
  return {
    low: Math.max(result.overallScore + 1, result.potentialScore - spread),
    high: Math.min(100, result.potentialScore + spread),
  };
}

export function buildNarrative(
  result: AnalysisResult,
  targetRole: string | null,
): ReportNarrative {
  return {
    potentialGains: buildPotentialGains(result),
    headlineFindings: buildHeadlineFindings(result),
    positioning: buildPositioning(result, targetRole),
    gap: buildGapAnalysis(result),
    recommendation: buildRecommendation(result, targetRole),
    transformation: buildTransformationPreview(result),
    potentialRange: potentialRange(result),
  };
}

export { PACKAGE_IDS };
export type { PackageId };
