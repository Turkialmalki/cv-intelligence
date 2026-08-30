import { z } from "zod";

import { PACKAGE_IDS, type PackageId } from "../packages/ids";

import type { CareerPresenceAnalysis } from "./analysis";
import { confirmedRatio, type CareerProfile } from "./profile";

/**
 * The offer recommendation engine.
 *
 * One recommendation, with a reason the prospect could read without wincing.
 *
 * The rule that matters most here is the one that costs money in the short
 * run: when someone's material is already strong, the engine says so and
 * recommends the smallest honest thing rather than the most expensive one. A
 * prospect who is told they need a full rewrite when they do not either buys
 * once and never returns, or — more often — recognises the pitch and leaves.
 * Trust converts better than pressure, and it compounds.
 *
 * The three package ids are the ones the database already seeds. Prices are
 * never referenced here: this decides *what* to recommend, and the price of
 * that package comes from `service_packages` at render time.
 */

export const offerRecommendationSchema = z.object({
  primaryOffer: z.enum(PACKAGE_IDS).nullable(),
  secondaryOffer: z.enum(PACKAGE_IDS).nullable(),
  reason: z.string(),
  reasonAr: z.string(),
  /** 0–1. How much the inputs actually supported this choice. */
  confidence: z.number().min(0).max(1),
  /** The signals that produced it, so the operator can sanity-check. */
  rationale: z.array(z.string()),
});
export type OfferRecommendation = z.infer<typeof offerRecommendationSchema>;

export interface OfferInputs {
  profile: CareerProfile;
  analysis: CareerPresenceAnalysis;
  /**
   * Overall score of a CV analysis for this lead, when one exists. Null means
   * we have never seen their CV, which is itself informative — it is the most
   * common state for a cold LinkedIn lead.
   */
  cvScore: number | null;
  /** Packages already paid for. Never recommended again. */
  purchasedPackages: readonly string[];
  /** Whether they have opened the preview, viewed pricing, started checkout. */
  engagement?: {
    openedPreview?: boolean;
    viewedOffer?: boolean;
    startedCheckout?: boolean;
  };
}

const STRONG_PRESENCE = 74;
const WEAK_PRESENCE = 52;
const STRONG_CV = 72;
const WEAK_CV = 58;
const MEANINGFUL_GAP = 14;

export function recommendOffer(inputs: OfferInputs): OfferRecommendation {
  const { profile, analysis, cvScore, purchasedPackages } = inputs;
  const purchased = new Set(purchasedPackages);
  const rationale: string[] = [];

  const presence = analysis.score;
  const gap = analysis.gap;
  const senior =
    profile.inferred.seniority === "senior" ||
    profile.inferred.seniority === "lead" ||
    profile.inferred.seniority === "executive";

  rationale.push(`Career presence ${presence}/100 (${analysis.band}).`);
  rationale.push(
    `Strength ${analysis.strengthIndex} vs presentation ${analysis.presentationIndex} — gap ${gap}.`,
  );
  rationale.push(
    cvScore === null ? "No CV on file." : `CV analysis scored ${cvScore}/100.`,
  );
  if (purchased.size > 0) {
    rationale.push(`Already purchased: ${[...purchased].join(", ")}.`);
  }

  /* ---------------------------------------------------------------- */
  /* Existing customers — sell only what is genuinely left            */
  /* ---------------------------------------------------------------- */

  if (purchased.has("career_presence")) {
    return build({
      primaryOffer: null,
      secondaryOffer: null,
      reason:
        "You already have the complete package. There is nothing further " +
        "worth selling you right now — the next useful step is refreshing it " +
        "when your role changes.",
      reasonAr:
        "لديك الباقة الكاملة بالفعل. لا يوجد ما يستحق بيعه لك الآن — الخطوة " +
        "المفيدة التالية هي التحديث عند تغيّر دورك.",
      confidence: 1,
      rationale,
    });
  }

  if (purchased.has("full_transformation")) {
    rationale.push("CV already transformed — the remaining gap is positioning.");
    return build({
      primaryOffer: "career_presence",
      secondaryOffer: null,
      reason:
        "Your CV is done. What it is not doing yet is working anywhere except " +
        "an application — your profile and your public presence still say " +
        "something weaker than the CV now does.",
      reasonAr:
        "سيرتك الذاتية جاهزة. ما لم تفعله بعد هو العمل خارج نطاق التقديم — " +
        "ملفك المهني وحضورك العام ما زالا يقولان أقل مما تقوله سيرتك الآن.",
      confidence: 0.85,
      rationale,
    });
  }

  if (purchased.has("intelligence_review")) {
    rationale.push("Review purchased — the rewrite is the natural next step.");
    return build({
      primaryOffer: "full_transformation",
      secondaryOffer: "career_presence",
      reason:
        "You have the diagnosis. The rewrite is the part that actually " +
        "changes what a reader sees.",
      reasonAr:
        "لديك التشخيص. إعادة الكتابة هي الجزء الذي يغيّر فعلاً ما يراه القارئ.",
      confidence: 0.9,
      rationale,
    });
  }

  /* ---------------------------------------------------------------- */
  /* New prospects                                                     */
  /* ---------------------------------------------------------------- */

  // Strong everything. Do not manufacture a problem.
  if (presence >= STRONG_PRESENCE && gap < MEANINGFUL_GAP) {
    const hasPortfolioMaterial =
      profile.projects.length + profile.achievements.length >= 3;

    rationale.push("Presentation already strong — no rewrite justified.");

    return build({
      primaryOffer: hasPortfolioMaterial ? "career_presence" : "intelligence_review",
      secondaryOffer: null,
      reason: hasPortfolioMaterial
        ? "Your CV and your positioning are both in good shape, so a rewrite " +
          "would be selling you something you do not need. What you do not " +
          "have is anywhere for this material to live outside a document — " +
          "the projects and results you have already written are enough for a " +
          "proper professional presence."
        : "Honestly, your fundamentals are already sound. A full rewrite would " +
          "not move you much. The review is worth it only if you want a second " +
          "read on the details.",
      reasonAr: hasPortfolioMaterial
        ? "سيرتك وتموضعك في حالة جيدة، وإعادة الكتابة ستكون بيع شيء لا تحتاجه. " +
          "ما ينقصك هو مكان يعيش فيه هذا المحتوى خارج المستند — مشاريعك ونتائجك " +
          "المكتوبة كافية لبناء حضور مهني حقيقي."
        : "بصراحة، أساسياتك سليمة بالفعل. إعادة الكتابة الكاملة لن تحرّكك كثيراً. " +
          "المراجعة تستحق فقط إن أردت رأياً ثانياً في التفاصيل.",
      confidence: confidenceFor(inputs, 0.8),
      rationale,
    });
  }

  // Strong senior professional whose material is good but whose positioning
  // is doing none of the work. The highest-value case in the funnel.
  if (senior && gap >= MEANINGFUL_GAP && presence >= WEAK_PRESENCE) {
    rationale.push("Senior with a large strength/presentation gap.");
    return build({
      primaryOffer: "career_presence",
      secondaryOffer: "full_transformation",
      reason:
        "The experience is there — what is missing is that anyone reading " +
        "quickly can tell. That is a positioning problem across your CV and " +
        "your profile at once, not a document problem in one of them.",
      reasonAr:
        "الخبرة موجودة — الناقص أن يتمكن القارئ السريع من رؤيتها. هذه مشكلة " +
        "تموضع تشمل سيرتك وملفك المهني معاً، لا مشكلة مستند واحد.",
      confidence: confidenceFor(inputs, 0.85),
      rationale,
    });
  }

  // A CV we have seen and that is weak, against a profile that reads well.
  if (cvScore !== null && cvScore < WEAK_CV && presence >= STRONG_PRESENCE - 10) {
    rationale.push("CV materially weaker than the profile.");
    return build({
      primaryOffer: "full_transformation",
      secondaryOffer: "career_presence",
      reason:
        "Your profile reads better than your CV does. Since the CV is what " +
        "gets screened, that is the one costing you interviews.",
      reasonAr:
        "ملفك المهني أفضل من سيرتك الذاتية. وبما أن السيرة هي ما يُفرز، فهي " +
        "التي تكلفك المقابلات.",
      confidence: confidenceFor(inputs, 0.85),
      rationale,
    });
  }

  // A strong CV behind weak positioning.
  if (cvScore !== null && cvScore >= STRONG_CV && presence < WEAK_PRESENCE) {
    rationale.push("Strong CV, weak public positioning.");
    return build({
      primaryOffer: "career_presence",
      secondaryOffer: "intelligence_review",
      reason:
        "Your CV is already doing its job. Your public positioning is not — " +
        "which means you are only visible to the roles you apply for, not the " +
        "ones that would come to you.",
      reasonAr:
        "سيرتك الذاتية تؤدي دورها بالفعل، أما تموضعك العام فلا — ما يعني أنك " +
        "ظاهر فقط للوظائف التي تتقدم لها، لا التي قد تأتي إليك.",
      confidence: confidenceFor(inputs, 0.85),
      rationale,
    });
  }

  // Both weak.
  if (presence < WEAK_PRESENCE && (cvScore === null || cvScore < WEAK_CV)) {
    rationale.push("Presentation weak across the board.");
    return build({
      primaryOffer: "full_transformation",
      secondaryOffer: "career_presence",
      reason:
        "The raw material is there, but almost none of it is landing — the " +
        "wording is describing duties where it should be showing results. " +
        "That is a rewrite, and it is the step that changes the most.",
      reasonAr:
        "المادة الخام موجودة، لكن معظمها لا يصل — الصياغة تصف مهام حيث يجب أن " +
        "تُظهر نتائج. هذه إعادة كتابة، وهي الخطوة الأكثر تأثيراً.",
      confidence: confidenceFor(inputs, 0.8),
      rationale,
    });
  }

  // The middle: solid material, uneven presentation.
  rationale.push("Mid-range presentation — the rewrite is the clear lever.");
  return build({
    primaryOffer: "full_transformation",
    secondaryOffer: gap >= MEANINGFUL_GAP ? "career_presence" : "intelligence_review",
    reason:
      "The experience is solid and parts of it already read well. The rest is " +
      "underselling the same career — which is a rewrite of the wording, not " +
      "a change to the substance.",
    reasonAr:
      "الخبرة متينة وبعض أجزائها تُقرأ جيداً بالفعل. أما البقية فتقلّل من قيمة " +
      "المسيرة نفسها — وهذه إعادة صياغة، لا تغيير في المضمون.",
    confidence: confidenceFor(inputs, 0.75),
    rationale,
  });
}

/**
 * Confidence in the recommendation.
 *
 * Anchored on how much of the profile came from something the person actually
 * wrote. A recommendation built on a thin, largely inferred profile is a
 * guess, and the admin view shows it as one rather than dressing it in a
 * decimal place.
 */
function confidenceFor(inputs: OfferInputs, base: number): number {
  const { profile } = inputs;

  let confidence = base;

  const confirmed = confirmedRatio(profile);
  if (confirmed < 0.5) confidence -= 0.25;
  else if (confirmed < 0.75) confidence -= 0.1;

  const describedRoles = profile.experience.filter(
    (role) => role.bullets.length > 0,
  ).length;
  if (describedRoles === 0) confidence -= 0.2;
  else if (describedRoles >= 2) confidence += 0.05;

  if (inputs.cvScore !== null) confidence += 0.05;
  if (inputs.engagement?.startedCheckout) confidence += 0.05;

  return Math.max(0.1, Math.min(1, Math.round(confidence * 100) / 100));
}

function build(
  input: Omit<OfferRecommendation, "primaryOffer" | "secondaryOffer"> & {
    primaryOffer: PackageId | null;
    secondaryOffer: PackageId | null;
  },
): OfferRecommendation {
  return offerRecommendationSchema.parse(input);
}
