import { z } from "zod";

import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerIntelligence } from "./intelligence";
import type { CareerProfile } from "./profile";
import { themeLabel } from "./themes";

/**
 * The message the operator sends.
 *
 * This has one job: read as though a person wrote it after actually looking
 * at the profile. Everything that makes AI outreach recognisable is banned
 * here by construction rather than by instruction —
 *
 *   * no "I hope this message finds you well";
 *   * no compliment that could be pasted onto anyone ("impressive background");
 *   * no urgency, no scarcity, no "quick question";
 *   * no emoji, no bullet points, no bold;
 *   * short paragraphs, plain words, one link, one soft close.
 *
 * The personalisation is the specific detail: their domain, their own words,
 * the concrete thing that is wrong. A message that names something only
 * someone who read the profile could name is the entire difference between a
 * reply and a report.
 *
 * Deterministic templates with real inserts, not a model call. That is
 * deliberate — the phrasing is the part of this system where a model most
 * reliably sounds like a model, and there is no cost budget for a call that
 * makes the output worse.
 */

export const OUTREACH_VERSION = "outreach-1.0.0";

export const outreachMessageSchema = z.object({
  channel: z.enum(["linkedin_dm", "linkedin_connect", "email", "whatsapp"]),
  label: z.string(),
  labelAr: z.string(),
  /** Plain text, ready to paste. No markdown. */
  body: z.string(),
  bodyAr: z.string(),
  /** Characters, so the UI can warn about the connect-note limit. */
  length: z.number().int(),
});
export type OutreachMessage = z.infer<typeof outreachMessageSchema>;

export const outreachSchema = z.object({
  messages: z.array(outreachMessageSchema),
  /** Follow-up to send if the preview is opened but nothing happens. */
  followUp: outreachMessageSchema.nullable(),
  version: z.string(),
});
export type Outreach = z.infer<typeof outreachSchema>;

export interface OutreachInputs {
  profile: CareerProfile;
  analysis: CareerPresenceAnalysis;
  intelligence: CareerIntelligence;
  previewUrl: string;
  /** The operator's own first name, signed at the end when configured. */
  senderName?: string | null;
}

/* -------------------------------------------------------------------------- */
/* The specific observation                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The one sentence that proves the profile was read.
 *
 * Ordered by how specific the available evidence is. A domain combination is
 * the strongest — it names something about their career that a generic
 * message could not — and the fallback never claims more than "your
 * experience reads stronger than the wording", which is true of the profiles
 * that reach this branch.
 */
function specificObservation(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
): { en: string; ar: string } {
  const themes = profile.inferred.careerThemes;
  const years = profile.inferred.yearsExperience;
  const headline = profile.positioning.headline?.trim();
  const title = profile.identity.currentTitle?.trim();

  // Headline that repeats the job title — the most common, most concrete
  // observation, and one they can verify in two seconds.
  if (headline && title && headline.toLowerCase() === title.toLowerCase()) {
    return {
      en: `your headline is just your job title, so it's not telling anyone what you actually specialise in`,
      ar: `عنوانك المهني هو مسماك الوظيفي فقط، فلا يخبر أحداً بما تتخصص فيه فعلاً`,
    };
  }

  if (themes.length >= 2) {
    const [first, second] = themes;
    return {
      en: `you've got ${first?.toLowerCase()} and ${second?.toLowerCase()} experience sitting side by side, and the profile doesn't really make that combination visible`,
      ar: `لديك خبرة في ${themeLabel(first ?? "", "ar")} و${themeLabel(second ?? "", "ar")} جنباً إلى جنب، والملف لا يُظهر هذه التركيبة فعلاً`,
    };
  }

  const bullets = profile.experience.flatMap((role) => role.bullets);
  const quantified = profile.achievements.length;
  if (bullets.length >= 4 && quantified === 0) {
    return {
      en: `none of what you've written has a number attached to it, so the results are invisible even though the work clearly isn't small`,
      ar: `لا يوجد رقم واحد مرتبط بما كتبته، فالنتائج غير مرئية رغم أن العمل واضح أنه ليس صغيراً`,
    };
  }

  if (themes.length === 1 && years !== null && years >= 5) {
    return {
      en: `you've spent ${years} years concentrated in ${themes[0]?.toLowerCase()}, and the profile reads more generally than that`,
      ar: `قضيت ${years} سنوات مركّزة في ${themeLabel(themes[0] ?? "", "ar")}، والملف يُقرأ بشكل أعمّ من ذلك`,
    };
  }

  if (analysis.gap >= 12) {
    return {
      en: `the experience is stronger than the way it's currently written`,
      ar: `الخبرة أقوى من الطريقة المكتوبة بها حالياً`,
    };
  }

  return {
    en: `a few parts of how it's positioned are underselling the experience behind them`,
    ar: `بعض جوانب التموضع تقلّل من قيمة الخبرة التي خلفها`,
  };
}

/* -------------------------------------------------------------------------- */
/* Messages                                                                   */
/* -------------------------------------------------------------------------- */

export function generateOutreach(inputs: OutreachInputs): Outreach {
  const { profile, analysis, previewUrl, senderName } = inputs;

  const name = profile.identity.nameConfirmed
    ? (profile.identity.firstName ?? profile.identity.name)
    : null;

  // No confirmed name means no name in the greeting. "Hi there" from a
  // stranger is mildly awkward; "Hi Mohammad" to someone called Mohammed is
  // the end of the conversation.
  const greetingEn = name ? `Hi ${name} —` : "Hi —";
  const greetingAr = name ? `مرحباً ${name}،` : "مرحباً،";

  const observation = specificObservation(profile, analysis);
  const signOffEn = senderName?.trim() ? `\n\n${senderName.trim()}` : "";
  const signOffAr = senderName?.trim() ? `\n\n${senderName.trim()}` : "";

  /* --- The main DM ------------------------------------------------------ */

  const dmEn = [
    `${greetingEn} I had a look through your background.`,
    ``,
    `You've clearly got solid experience, but ${observation.en}.`,
    ``,
    `Rather than send you a generic pitch, I put together a short private preview showing what I mean:`,
    previewUrl,
    ``,
    `Have a look when you get a minute. If the direction makes sense we can take it further, and if not that's completely fine.${signOffEn}`,
  ].join("\n");

  const dmAr = [
    `${greetingAr} اطلعت على خبرتك المهنية.`,
    ``,
    `من الواضح أن لديك خبرة متينة، لكن ${observation.ar}.`,
    ``,
    `بدل أن أرسل لك عرضاً عاماً، جهّزت معاينة خاصة قصيرة توضّح ما أقصده:`,
    previewUrl,
    ``,
    `اطّلع عليها حين يتاح لك وقت. إن كان الاتجاه منطقياً يمكننا المتابعة، وإن لم يكن فلا مشكلة إطلاقاً.${signOffAr}`,
  ].join("\n");

  /* --- The connection note (300-character limit) ------------------------ */

  const connectEn = name
    ? `Hi ${name} — I looked at your profile and noticed ${observation.en}. I put together a short preview of what I mean, happy to send it over if useful.`
    : `Hi — I looked at your profile and noticed ${observation.en}. I put together a short preview of what I mean, happy to send it over if useful.`;

  const connectAr = name
    ? `مرحباً ${name}، اطلعت على ملفك ولاحظت أن ${observation.ar}. جهّزت معاينة قصيرة توضّح ذلك، ويسعدني إرسالها إن كانت مفيدة.`
    : `مرحباً، اطلعت على ملفك ولاحظت أن ${observation.ar}. جهّزت معاينة قصيرة توضّح ذلك، ويسعدني إرسالها إن كانت مفيدة.`;

  /* --- Follow-up, for a preview opened and left ------------------------- */

  const followUpEn = [
    `${greetingEn} you had a look at the preview I sent.`,
    ``,
    `No pressure either way — I'd just rather know if it wasn't useful than leave it sitting there. If any of it was off the mark, tell me which part and I'll explain where it came from.${signOffEn}`,
  ].join("\n");

  const followUpAr = [
    `${greetingAr} لاحظت أنك اطلعت على المعاينة التي أرسلتها.`,
    ``,
    `لا ضغط إطلاقاً — أفضّل فقط أن أعرف إن لم تكن مفيدة بدل تركها معلّقة. وإن كان أي جزء منها غير دقيق، أخبرني بأي جزء وسأوضح من أين جاء.${signOffAr}`,
  ].join("\n");

  const messages: OutreachMessage[] = [
    {
      channel: "linkedin_dm",
      label: "LinkedIn message",
      labelAr: "رسالة لينكدإن",
      body: dmEn,
      bodyAr: dmAr,
      length: dmEn.length,
    },
    {
      channel: "linkedin_connect",
      label: "Connection note",
      labelAr: "ملاحظة الاتصال",
      // The connect note has a hard 300-character limit and silently truncates.
      body: truncateNote(connectEn),
      bodyAr: truncateNote(connectAr),
      length: truncateNote(connectEn).length,
    },
  ];

  return outreachSchema.parse({
    messages,
    followUp: {
      channel: "linkedin_dm",
      label: "Follow-up (opened, no reply)",
      labelAr: "متابعة (فُتحت دون رد)",
      body: followUpEn,
      bodyAr: followUpAr,
      length: followUpEn.length,
    },
    version: OUTREACH_VERSION,
  });
}

/** Trims to LinkedIn's connection-note limit at a sentence boundary. */
function truncateNote(text: string, limit = 300): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("، "));
  return lastStop > limit * 0.5 ? cut.slice(0, lastStop + 1) : `${cut.trim()}…`;
}
