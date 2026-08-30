import { LOCATION_HINTS, parseDateRange } from "../../analysis/normalize";
import { containsArabic, normalizeForMatch } from "../../analysis/text";

/**
 * What a single line of a pasted profile actually is.
 *
 * The paste path previously had one implicit rule — "a short line inside the
 * experience section is a role header" — and that rule is wrong for most of
 * what LinkedIn puts inside the experience section. A role block carries the
 * title, the employer, the dates, a skills chip, a location and a work
 * arrangement, all as sibling lines of similar length. Treating them
 * uniformly is how a city became a job title.
 *
 * So each line is classified explicitly, with a confidence, and callers are
 * expected to act on the confidence rather than the label alone. The rule the
 * whole module serves: **prefer no title over a wrong title**. A prospect who
 * reads "Al Kharj | HR & talent" at the top of their own preview does not
 * conclude that one field was mis-parsed; they conclude the analysis is fake.
 *
 * Dictionaries below are supporting evidence, never the sole logic. Every
 * decision combines a structural signal (punctuation, position, the shape of
 * the line) with vocabulary, because a gazetteer or a role-noun list can
 * never be complete and this has to behave sensibly on the first Nigerian
 * logistics profile as well as the hundredth Saudi retail one.
 */

export const LINE_CLASSIFICATIONS = [
  "job_title",
  "employer",
  "location",
  "skill_or_topic",
  "section_label",
  "date",
  "education",
  "work_arrangement",
  "interface_noise",
  "free_text",
] as const;

export type LineClassification = (typeof LINE_CLASSIFICATIONS)[number];

export interface ClassifiedLine {
  text: string;
  classification: LineClassification;
  /** 0–1. Callers must gate on this, not on the label alone. */
  confidence: number;
  /** Which signals fired, for the admin's parsed-source view. */
  signals: string[];
}

/* -------------------------------------------------------------------------- */
/* Vocabulary — supporting evidence only                                      */
/* -------------------------------------------------------------------------- */

/**
 * Nouns that name a position rather than a subject.
 *
 * "Customer service" is a field; "Customer service supervisor" is a job. The
 * difference is one of these words, which is why their presence is the
 * strongest single signal that a line is a title.
 */
const ROLE_NOUNS = [
  "manager", "supervisor", "advisor", "adviser", "specialist", "coordinator",
  "engineer", "analyst", "director", "lead", "officer", "consultant",
  "representative", "executive", "head", "developer", "designer",
  "accountant", "administrator", "assistant", "associate", "technician",
  "architect", "scientist", "president", "partner", "chief", "founder",
  "intern", "trainee", "clerk", "agent", "planner", "auditor", "buyer",
  "cashier", "teacher", "instructor", "nurse", "pharmacist", "receptionist",
  "secretary", "strategist", "writer", "editor", "producer", "recruiter",
  "controller", "operator", "inspector", "supervisory",
  "مشرف", "مستشار", "أخصائي", "اخصائي", "مدير", "منسق", "موظف", "ممثل",
  "قائد", "مهندس", "محلل", "رئيس", "مطور", "مصمم", "محاسب", "مساعد",
  "سكرتير", "كاتب", "فني", "مندوب", "amين", "مراقب", "مسؤول", "مدرب",
  "معلم", "ممرض", "صيدلي", "مستقبل", "متدرب",
];

/**
 * Competencies and subject areas.
 *
 * These name what someone knows, not what they were employed as. LinkedIn
 * lists them under a role in a skills chip, one line below the title, which
 * is precisely where a naive parser looks for the title.
 */
const SKILL_TOPIC_TERMS = [
  "customer satisfaction", "customer service", "customer experience",
  "teamwork", "communication", "leadership", "sales", "marketing",
  "operations", "human resources", "microsoft excel", "microsoft office",
  "time management", "problem solving", "negotiation", "presentation",
  "project management", "data analysis", "public speaking", "research",
  "رضا العميل", "رضاء العميل", "خدمة العملاء", "خدمة عملاء", "العمل الجماعي",
  "التواصل", "القيادة", "المبيعات", "التسويق", "العمليات", "الموارد البشرية",
  "إجادة الكمبيوتر", "اجادة الكمبيوتر", "آداب الهاتف", "اداب الهاتف",
  "إدارة الوقت", "حل المشكلات", "التفاوض", "العرض والتقديم",
  "المساعدة الإدارية", "المساعدة الادارية", "قطاع خاص", "قطاع عام",
];

/** Section headings, in both scripts. */
const SECTION_LABELS = [
  "about", "experience", "education", "skills", "projects", "courses",
  "certifications", "licenses & certifications", "recommendations",
  "languages", "interests", "volunteering", "publications", "activity",
  "highlights", "services", "honors & awards", "achievements",
  "نبذة", "الخبرات", "الخبرة", "التعليم", "المهارات", "المشاريع",
  "الشهادات", "التوصيات", "اللغات", "الاهتمامات", "التطوع", "الإنجازات",
  "الانجازات", "الدورات", "أبرز", "الخدمات",
];

/** How LinkedIn labels where the work happens. Never a job title. */
const WORK_ARRANGEMENTS = [
  "on-site", "onsite", "on site", "remote", "hybrid",
  "عن بعد", "عن بُعد", "حضوري", "هجين", "في الموقع",
];

/** Organisation suffixes — strong evidence a line names an employer. */
const EMPLOYER_MARKERS = [
  "inc", "llc", "ltd", "limited", "gmbh", "corp", "corporation", "company",
  "co", "group", "holding", "holdings", "bank", "university", "college",
  "school", "hospital", "clinic", "foundation", "institute", "agency",
  "authority", "ministry", "consulting", "technologies", "solutions",
  "شركة", "مؤسسة", "مجموعة", "بنك", "جامعة", "كلية", "مدرسة", "مستشفى",
  "وزارة", "هيئة", "مركز", "معهد",
];

/**
 * The skills chip LinkedIn renders beneath a role.
 *
 * Shape: "Skill A, Skill B and +12 skills". Matching the tail is reliable in
 * a way that matching the skill names is not, because the names are ordinary
 * words and the tail is generated markup.
 */
const SKILLS_CHIP_RE =
  /(?:\band\s*\+?\s*\d+\s*(?:more\s*)?skills?|و\s*\+?\s*\d+\s*مهارات?|\+\d+\s*skills?)\s*$/i;

/** "See all", counts, engagement numbers and other rendered chrome. */
const INTERFACE_RE = [
  /^\d+(?:,\d{3})*\+?$/,
  /^\d+\s*(?:d|w|mo|y|h|m)$/i,
  /^(?:view|show|see)\b/i,
  /^\w+ logo$/i,
  /reposted this$/i,
  /^cover photo$/i,
  /is a mutual connection$/i,
  /^…?\s*more$/i,
];

/* -------------------------------------------------------------------------- */

function containsTerm(folded: string, terms: readonly string[]): string | null {
  for (const term of terms) {
    const needle = normalizeForMatch(term);
    if (!needle) continue;
    // Whole-token containment for short Latin needles, so "co" does not match
    // "coordinator" and "lead" does not match "leadership".
    if (needle.length <= 4 && !containsArabic(needle)) {
      const tokens = folded.split(/[^a-z0-9]+/).filter(Boolean);
      if (tokens.includes(needle)) return term;
      continue;
    }
    if (folded.includes(needle)) return term;
  }
  return null;
}

/** Strips a trailing " · On-site" style suffix and reports it. */
function splitArrangement(text: string): {
  body: string;
  arrangement: string | null;
} {
  const parts = text.split(/\s*[·|•]\s*/).filter((part) => part.trim());
  if (parts.length < 2) return { body: text, arrangement: null };

  const last = parts[parts.length - 1] ?? "";
  if (containsTerm(normalizeForMatch(last), WORK_ARRANGEMENTS)) {
    return { body: parts.slice(0, -1).join(" · "), arrangement: last };
  }
  return { body: text, arrangement: null };
}

/**
 * Classifies one line.
 *
 * Ordered most-decisive first. Each branch returns a confidence reflecting
 * how much of the judgement rests on structure (high) versus vocabulary
 * alone (lower), so a caller enforcing a threshold gets the behaviour the
 * threshold implies.
 */
export function classifyLine(raw: string): ClassifiedLine {
  const text = raw.trim();
  const signals: string[] = [];
  const folded = normalizeForMatch(text);

  const done = (
    classification: LineClassification,
    confidence: number,
  ): ClassifiedLine => ({ text, classification, confidence, signals });

  if (!text) return done("interface_noise", 1);

  // --- Rendered chrome ----------------------------------------------------
  for (const pattern of INTERFACE_RE) {
    if (pattern.test(text)) {
      signals.push(`interface:${pattern.source.slice(0, 24)}`);
      return done("interface_noise", 0.95);
    }
  }

  // --- Skills chip --------------------------------------------------------
  // Deliberately ahead of everything else: the chip's leading item is almost
  // always a competency that also reads as a plausible standalone line, and
  // this is the line that became a job title.
  if (SKILLS_CHIP_RE.test(text)) {
    signals.push("skills-chip-suffix");
    return done("skill_or_topic", 0.97);
  }

  // --- Work arrangement, alone on its line --------------------------------
  if (containsTerm(folded, WORK_ARRANGEMENTS) && text.split(/\s+/).length <= 3) {
    signals.push("work-arrangement");
    return done("work_arrangement", 0.95);
  }

  // --- Section heading ----------------------------------------------------
  if (SECTION_LABELS.some((label) => normalizeForMatch(label) === folded)) {
    signals.push("section-label-exact");
    return done("section_label", 0.96);
  }

  // --- Dates --------------------------------------------------------------
  const dates = parseDateRange(text);
  if (dates !== null && dates.startYear !== null && text.length <= 40) {
    signals.push("date-range");
    return done("date", 0.9);
  }

  const roleNoun = containsTerm(folded, ROLE_NOUNS);

  // --- Location -----------------------------------------------------------
  // Structural signal first: a trailing work arrangement means LinkedIn
  // rendered this as the role's place, whatever the place happens to be
  // called. That is what makes this work for cities absent from the list.
  const { body, arrangement } = splitArrangement(text);
  const bodyFolded = normalizeForMatch(body);
  const placeHit = containsTerm(bodyFolded, LOCATION_HINTS);
  const commaGeo = body.split(",").length >= 2 && body.split(/\s+/).length <= 8;
  const employerHit = containsTerm(folded, EMPLOYER_MARKERS);

  // A trailing work arrangement is structural: LinkedIn only renders it on
  // the role's place line, so it decides the question regardless of what the
  // place is called. This is what makes the branch work for cities no
  // gazetteer will ever contain.
  if (arrangement && !roleNoun && !employerHit) {
    signals.push("trailing-work-arrangement");
    if (placeHit) signals.push(`gazetteer:${placeHit}`);
    return done("location", placeHit || commaGeo ? 0.97 : 0.85);
  }

  // --- Employer -----------------------------------------------------------
  // Ahead of the gazetteer, and that order is load-bearing: "الشركة السعودية
  // للعدد والادوات ساكو" contains the token for "Saudi", so consulting the
  // place list first classified an employer as a location. An organisation
  // word is the stronger signal — countries appear inside company names far
  // more often than company words appear inside place names.
  if (employerHit && !roleNoun) {
    signals.push(`employer-marker:${employerHit}`);
    return done("employer", 0.85);
  }

  if (placeHit && !roleNoun) {
    signals.push(`gazetteer:${placeHit}`);
    if (commaGeo) signals.push("comma-separated-geography");
    return done("location", commaGeo ? 0.95 : 0.88);
  }

  // --- Job title ----------------------------------------------------------
  if (roleNoun) {
    signals.push(`role-noun:${roleNoun}`);
    // A title is short. A sentence containing "manager" is a responsibility.
    const words = text.split(/\s+/).length;
    if (words <= 8) return done("job_title", 0.92);
    signals.push("too-long-for-a-title");
    return done("free_text", 0.4);
  }

  // --- Skill or topic -----------------------------------------------------
  const topicHit = containsTerm(folded, SKILL_TOPIC_TERMS);
  if (topicHit) {
    signals.push(`topic-term:${topicHit}`);
    return done("skill_or_topic", 0.82);
  }

  // --- Nothing decisive ---------------------------------------------------
  // Explicitly low confidence. A caller asking "is this a job title?" must
  // get "not confidently" rather than a guess, because the guess is the bug.
  signals.push("no-decisive-signal");
  return done("free_text", 0.3);
}

/** The bar a line must clear to be used as a role title anywhere. */
export const TITLE_CONFIDENCE_THRESHOLD = 0.6;

/**
 * Whether a string is safe to present as somebody's job title.
 *
 * Used by the positioning guard and the quality gate. Anything classified as
 * a place, a competency, a heading or undecidable free text fails, however
 * plausible it looked in isolation.
 */
export function isUsableJobTitle(text: string | null | undefined): boolean {
  const trimmed = text?.trim();
  if (!trimmed) return false;

  const result = classifyLine(trimmed);

  if (result.classification === "job_title") {
    return result.confidence >= TITLE_CONFIDENCE_THRESHOLD;
  }

  // Positively identified as something else. These are the failures that
  // produced "Al Kharj | HR & talent", and they are refused outright.
  const NOT_A_TITLE: ReadonlyArray<LineClassification> = [
    "location",
    "skill_or_topic",
    "section_label",
    "work_arrangement",
    "interface_noise",
    "date",
    "employer",
    "education",
  ];
  if (NOT_A_TITLE.includes(result.classification)) return false;

  /*
   * Undecidable. Accept, if the string is at least shaped like a title.
   *
   * Requiring a match against the role-noun list instead would be stricter
   * and wrong: it rejects "Barista", "Chef", "Welder", "Pilot" and every
   * other legitimate occupation the list does not happen to name, and a
   * whitelist of job titles is not a thing that can be completed. The list
   * is evidence *for* a title; its absence is not evidence against one.
   *
   * The asymmetry is deliberate. Refusing a known-bad classification is a
   * decision made on evidence; refusing everything unrecognised is a
   * decision made on ignorance, and it would quietly blank the title of
   * every unusual career this product exists to serve.
   */
  return isTitleShaped(trimmed);
}

/** Short, unpunctuated, no digits — the shape of a job title. */
function isTitleShaped(text: string): boolean {
  if (text.length > 60) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 6) return false;
  if (/[.!?؟:;]$/.test(text)) return false;
  if (/\d{4}/.test(text)) return false;
  return true;
}

/* -------------------------------------------------------------------------- */
/* Artifact sanitation                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Trailing interface words the copy captured as part of a real value.
 *
 * These arrive welded onto otherwise-good data — "Prince Sattam bin Abdulaziz
 * University logo" is the institution plus the alt text of its image — so the
 * line cannot simply be dropped. The suffix is stripped and the value kept.
 */
const UI_SUFFIXES = [
  "logo",
  "company logo",
  "school logo",
  "profile picture",
  "profile photo",
  "cover photo",
  "شعار",
  "شعار الشركة",
  "صورة الملف الشخصي",
  "صورة الغلاف",
];

/** Whole strings that are interface text and never career content. */
const UI_STANDALONE = [
  "connections", "followers", "show all", "see more", "see less",
  "show more", "show less", "view profile", "message", "connect", "follow",
  "متابعون", "اتصالات", "عرض الكل", "عرض المزيد", "رسالة", "متابعة", "تواصل",
];

/**
 * Cleans a value before it is rendered inside an artifact.
 *
 * The CV, the LinkedIn concept and the portfolio are shown to the person as
 * finished work. A stray "logo" or "500+ connections" in one of them is not a
 * cosmetic slip — it is proof that nobody looked, which is the single claim
 * the whole preview exists to disprove.
 *
 * Returns null when nothing survives, so callers omit the field rather than
 * rendering an empty one.
 */
export function sanitizeArtifactText(
  value: string | null | undefined,
): string | null {
  const text = value?.trim();
  if (!text) return null;

  const folded = normalizeForMatch(text);
  if (UI_STANDALONE.some((term) => normalizeForMatch(term) === folded)) {
    return null;
  }

  let cleaned = text;
  // Longest first: "logo" would otherwise consume the tail of "company logo"
  // and leave the word "company" welded to the employer name.
  const suffixes = [...UI_SUFFIXES].sort((a, b) => b.length - a.length);
  for (const suffix of suffixes) {
    const pattern = new RegExp(
      `[\\s·|,-]*${suffix.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\s*$`,
      "i",
    );
    cleaned = cleaned.replace(pattern, "");
  }

  // Engagement counts welded to the end of a line.
  cleaned = cleaned
    .replace(/[\s·|,-]*\d[\d,]*\+?\s*(?:connections?|followers?)\s*$/i, "")
    .trim();

  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Drops a value that merely repeats one already shown nearby.
 *
 * LinkedIn renders the employer under the role and again as the role's own
 * subtitle, so a naive artifact prints the company twice in four lines — and
 * a CV that repeats the candidate's name under their name reads as broken
 * rather than as designed.
 */
export function dropIfDuplicate(
  value: string | null | undefined,
  ...others: Array<string | null | undefined>
): string | null {
  const text = value?.trim();
  if (!text) return null;

  const folded = normalizeForMatch(text);
  const clash = others.some((other) => {
    const compare = other?.trim();
    return compare ? normalizeForMatch(compare) === folded : false;
  });

  return clash ? null : text;
}
