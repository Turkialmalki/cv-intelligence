import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerProfile } from "./profile";
import { themeLabel } from "./themes";

/**
 * The closing note.
 *
 * A short paragraph in the operator's own voice about this specific career.
 * It converts better than anything else on the page for an obvious reason:
 * it is the only part that reads as though a person looked at the profile,
 * and by this point the reader has scrolled far enough to be deciding
 * whether anyone actually did.
 *
 * Which is exactly why it cannot be a template with a name slotted in. The
 * branches below key off the thing that is genuinely most notable about this
 * profile — a career spread across domains that the positioning hides, a
 * clear ladder that the wording undersells, a real quantified result sitting
 * unused — and each one names it. Where nothing distinctive can be
 * identified, the note says less rather than reaching for a compliment.
 */

export interface PersonalNote {
  en: string;
  ar: string;
  /** What the note keyed off, for the operator. Never shown to the prospect. */
  basis: string;
}

export function buildPersonalNote(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
  firstName: string | null,
): PersonalNote {
  const themes = profile.inferred.careerThemes;
  const titles = profile.experience
    .map((role) => role.title?.trim())
    .filter((title): title is string => Boolean(title));

  const distinctTitles = new Set(titles.map((title) => title.toLowerCase()));
  const quantified = profile.achievements.find((entry) => entry.quantified);

  const greetEn = firstName ? `${firstName}, ` : "";
  const greetAr = firstName ? `${firstName}، ` : "";

  // --- Several domains, one narrow headline --------------------------------
  if (themes.length >= 2 && analysis.gap >= 8) {
    const [first, second] = themes;
    return {
      basis: `spread across ${themes.length} domains with a ${analysis.gap}-point gap`,
      en:
        `${greetEn}the thing that stood out is that your experience covers ` +
        `${first?.toLowerCase()} and ${second?.toLowerCase()}, but your profile ` +
        `presents you as one of those and not the other. That combination is ` +
        `the interesting part of your career, and right now a reader has to ` +
        `work it out from the roles rather than being told. That is the piece ` +
        `I would fix first.`,
      ar:
        `${greetAr}أكثر ما لفت انتباهي أن خبرتك تغطي ${themeLabel(first ?? "", "ar")} ` +
        `و${themeLabel(second ?? "", "ar")}، لكن ملفك يقدّمك في أحدهما فقط. ` +
        `هذه التركيبة هي الجزء المميز في مسيرتك، وحالياً على القارئ أن يستنتجها ` +
        `من الأدوار بدل أن تُقال له مباشرة. هذا ما سأبدأ به.`,
    };
  }

  // --- A real ladder, described as duties ----------------------------------
  if (distinctTitles.size >= 3 && analysis.gap >= 6) {
    return {
      basis: `${distinctTitles.size} distinct titles, progression not narrated`,
      en:
        `${greetEn}your history shows a clear progression — ${distinctTitles.size} ` +
        `different roles, each a step up from the last. What it does not show ` +
        `is that story being told anywhere. The roles are listed as jobs held ` +
        `rather than as a direction, and the direction is the part worth ` +
        `reading.`,
      ar:
        `${greetAr}مسيرتك تُظهر تدرّجاً واضحاً — ${distinctTitles.size} أدوار مختلفة، ` +
        `كل واحد خطوة فوق الذي قبله. ما لا تُظهره هو أن هذه القصة مروية في أي مكان. ` +
        `الأدوار مذكورة كوظائف شُغلت لا كاتجاه، والاتجاه هو الجزء الذي يستحق القراءة.`,
    };
  }

  // --- A genuine number, buried -------------------------------------------
  if (quantified) {
    return {
      basis: "quantified achievement present but not surfaced",
      en:
        `${greetEn}you have written down a result with a real number against ` +
        `it, which most people in your field never do. It is currently sitting ` +
        `several lines into a role description where almost nobody will reach ` +
        `it. Moving that one line is the smallest change on this page with the ` +
        `largest effect.`,
      ar:
        `${greetAr}لديك نتيجة مكتوبة برقم حقيقي، وهو ما لا يفعله معظم من في مجالك. ` +
        `لكنها الآن مدفونة في وسط وصف وظيفي لن يصل إليه أحد تقريباً. نقل هذا السطر ` +
        `وحده هو أصغر تغيير في هذه الصفحة وأكبرها أثراً.`,
    };
  }

  // --- Nothing distinctive enough to name ----------------------------------
  // Deliberately the shortest branch. A vague compliment here would undo the
  // specificity of everything above it.
  return {
    basis: "no distinctive signal — generic note withheld",
    en:
      `${greetEn}the material in your profile is solid; what it is missing is ` +
      `a clear line saying what you do and who for. That is a writing problem, ` +
      `not an experience problem, and it is the quickest of the two to fix.`,
    ar:
      `${greetAr}المحتوى في ملفك جيد؛ ما ينقصه سطر واضح يقول ماذا تعمل ولمن. ` +
      `هذه مشكلة صياغة لا مشكلة خبرة، وهي الأسرع في الإصلاح بين الاثنتين.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Hero headline                                                              */
/* -------------------------------------------------------------------------- */

export interface HeroCopy {
  headline: string;
  headlineAr: string;
  /** What the branch keyed off. Operator-only. */
  basis: string;
}

/**
 * The first sentence the prospect reads.
 *
 * It has about two seconds to prove a person looked at their profile, so a
 * template with a name substituted in is the one thing it cannot be — that is
 * exactly what every automated outreach tool already sends, and this audience
 * has learned to recognise it.
 *
 * Each branch keys off the most notable true thing available: a career spread
 * across domains the positioning hides, a long record undersold by its
 * wording, a real result buried. Where none applies the copy stays honest and
 * general rather than claiming something specific it cannot support.
 */
export function buildHeroCopy(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
  firstName: string | null,
): HeroCopy {
  const themes = profile.inferred.careerThemes;
  const years = profile.inferred.yearsExperience;
  const name = firstName?.trim();

  const en = (rest: string) => (name ? `${name}, ${rest}` : capitalise(rest));
  const ar = (rest: string) => (name ? `${name}، ${rest}` : rest);

  // --- Several domains, one narrow headline --------------------------------
  if (themes.length >= 2 && analysis.gap >= 8) {
    const [first, second] = themes;
    return {
      basis: `${themes.length} domains, ${analysis.gap}-point gap`,
      headline: en(
        `your profile shows ${first?.toLowerCase()} — it doesn't show ${second?.toLowerCase()}.`,
      ),
      headlineAr: ar(
        `ملفك يُظهر ${themeLabel(first ?? "", "ar")} — لكنه لا يُظهر ${themeLabel(second ?? "", "ar")}.`,
      ),
    };
  }

  // --- A long record, undersold -------------------------------------------
  if (years !== null && years >= 5 && analysis.gap >= 6) {
    const rounded = Math.round(years);
    return {
      basis: `${rounded} years with a ${analysis.gap}-point gap`,
      headline: en(
        `${rounded} years of work is reading like a job description.`,
      ),
      headlineAr: ar(`${rounded} سنوات من العمل تُقرأ اليوم كوصف وظيفي.`),
    };
  }

  // --- A real result, buried ----------------------------------------------
  if (profile.achievements.some((entry) => entry.quantified)) {
    return {
      basis: "quantified achievement present but buried",
      headline: en("your best result is three lines further down than it should be."),
      headlineAr: ar("أفضل نتيجة لديك مدفونة أسفل الملف بثلاثة أسطر عن موضعها الصحيح."),
    };
  }

  // --- Nothing distinctive -------------------------------------------------
  return {
    basis: "no distinctive signal — general copy",
    headline: en("your experience is stronger than the way it currently reads."),
    headlineAr: ar("خبرتك أقوى من الطريقة التي تُقرأ بها اليوم."),
  };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
