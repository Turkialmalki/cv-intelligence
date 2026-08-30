import {
  BUSINESS_IMPACT_TERMS,
  FILLER_PHRASES,
  GENERIC_SKILLS,
  OWNERSHIP_TERMS,
  SENIORITY_TERMS,
  STRONG_ACTION_VERBS,
  TECHNICAL_SKILL_HINTS,
  WEAK_OPENERS,
} from "./lexicon";
import { normalizeForMatch } from "./text";

/**
 * Detectors for the qualitative signals the scorers reason about.
 * Every detector is pure and deterministic.
 */

/**
 * Percentages, currency, multipliers, counts with units, time savings.
 *
 * Matched against `normalizeForMatch` output, so every Arabic literal below is
 * written in that canonical form: diacritics stripped, alef/ya/ta-marbuta
 * variants folded, Arabic-Indic digits converted. That is why the terms read
 * "ساعه" and "اسبوع" rather than "ساعة" and "أسبوع" — the folded spelling is
 * what the matcher actually sees.
 *
 * Note the absence of `\b` on the Arabic patterns. JavaScript's word boundary
 * is defined over `[A-Za-z0-9_]`, so an Arabic letter is a non-word character
 * and `\b` before one can never match. Earlier versions of these patterns
 * carried a leading `\b` and were therefore dead: an Arabic CV stating
 * "أدرت فريقًا مكوّنًا من ١٢ شخصًا" scored as having no measurable result.
 */
const METRIC_PATTERNS: ReadonlyArray<RegExp> = [
  /\b\d+(?:\.\d+)?\s?%/, // 35%
  /\b(?:sar|usd|aed|eur|gbp|qar|kwd|egp)\s?\d/,
  /(?:\$|£|€)\s?\d/,
  /\b\d[\d,.]*\s?(?:k|m|bn|b|million|billion|thousand|mn)\b/,
  /\b\d+(?:\.\d+)?\s?x\b/, // 3x
  /\b\d[\d,]{2,}\b/, // 1,200 / 15000
  /\b\d+\s?(?:hours?|hrs?|days?|weeks?|months?|minutes?|mins?|seconds?)\b/,
  /\b(?:team|group|squad)\s+of\s+\d+/,
  /\b\d+\s+(?:people|employees|engineers|developers|staff|members|clients|customers|users|accounts|stores|branches|projects|vendors|suppliers|countries|markets)\b/,
  /\b(?:top|first)\s+\d+/,
  // Arabic, in canonical (folded) spelling and without `\b`.
  /\d+\s?٪/,
  /(?:ر\.س|ريال|درهم|جنيه)\s?\d/,
  /\d\s?(?:ر\.س|ريال|درهم|جنيه)/,
  /فريقا?\s+مكونا?\s+من\s+\d+/,
  /\d+\s?(?:مليون|الف|مليار)/,
  /\d+\s?(?:موظف|عميل|مشروع|فرع|متجر|ساعه|يوم|شهر|اسبوع|شخص|فرد|قناه|حمله|لوحه)/,
];

export function hasMetric(text: string): boolean {
  // The canonical form, not merely digit-normalised: without Arabic folding
  // a single tanween defeats every Arabic pattern above.
  const normalized = normalizeForMatch(text);
  return METRIC_PATTERNS.some((re) => re.test(normalized));
}

/** Extracts the leading verb-ish token of a bullet. */
export function firstToken(text: string): string {
  const cleaned = normalizeForMatch(text).replace(/^[^a-z؀-ۿ]+/, "");
  return cleaned.split(" ")[0] ?? "";
}

export function startsWithStrongVerb(text: string): boolean {
  const token = firstToken(text);
  if (!token) return false;
  if (STRONG_ACTION_VERBS.has(token)) return true;
  // Regular past-tense forms not in the list still read as action verbs.
  return /^[a-z]{4,}ed$/.test(token) && !WEAK_OPENERS.has(token);
}

/**
 * Bullets that open with a gerund ("Leading the migration…", "Managing a
 * team…") describe an ongoing activity rather than a delivered result. They
 * read as a job description; the past tense reads as a track record.
 */
export function startsWithGerund(text: string): boolean {
  const token = firstToken(text);
  if (token.length < 5 || !token.endsWith("ing")) return false;
  // Nouns that merely happen to end in -ing are not gerund framing.
  const NOUN_ING = new Set([
    "engineering", "marketing", "accounting", "banking", "consulting",
    "training", "manufacturing", "outsourcing", "onboarding", "briefing",
  ]);
  return !NOUN_ING.has(token);
}

export function startsWithWeakOpener(text: string): boolean {
  const normalized = normalizeForMatch(text);
  const token = firstToken(text);
  if (WEAK_OPENERS.has(token)) return true;
  return [...WEAK_OPENERS].some((w) => normalized.startsWith(`${w} `));
}

export function containsFiller(text: string): string | null {
  const normalized = normalizeForMatch(text);
  return (
    FILLER_PHRASES.find((p) => normalized.includes(normalizeForMatch(p))) ?? null
  );
}

export function isGenericSkill(skill: string): boolean {
  return GENERIC_SKILLS.has(normalizeForMatch(skill));
}

export function isTechnicalSkill(skill: string): boolean {
  const normalized = normalizeForMatch(skill);
  return TECHNICAL_SKILL_HINTS.some(
    (hint) =>
      normalized === normalizeForMatch(hint) ||
      normalized.includes(normalizeForMatch(hint)),
  );
}

export type SeniorityLevel = "executive" | "leadership" | "senior" | "entry" | "unknown";

export function detectSeniority(text: string): SeniorityLevel {
  const normalized = normalizeForMatch(text);
  const levels: SeniorityLevel[] = ["executive", "leadership", "senior", "entry"];
  for (const level of levels) {
    const terms = SENIORITY_TERMS[level as keyof typeof SENIORITY_TERMS];
    if (terms.some((t) => normalized.includes(normalizeForMatch(t)))) {
      return level;
    }
  }
  return "unknown";
}

export function countOwnershipSignals(text: string): number {
  const normalized = normalizeForMatch(text);
  return OWNERSHIP_TERMS.filter((t) => normalized.includes(normalizeForMatch(t)))
    .length;
}

export function countBusinessImpactSignals(text: string): number {
  const normalized = normalizeForMatch(text);
  return BUSINESS_IMPACT_TERMS.filter((t) =>
    normalized.includes(normalizeForMatch(t)),
  ).length;
}

/** Repeated sentence openers make a CV read as monotonous to recruiters. */
export function repeatedOpeners(bullets: string[]): Array<{
  opener: string;
  count: number;
}> {
  const counts = new Map<string, number>();
  for (const b of bullets) {
    const token = firstToken(b);
    if (token.length < 3) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 3)
    .map(([opener, count]) => ({ opener, count }))
    .sort((a, b) => b.count - a.count);
}

/** Ratio of bullets carrying at least one measurable outcome. */
export function quantifiedRatio(bullets: string[]): number {
  if (bullets.length === 0) return 0;
  return bullets.filter(hasMetric).length / bullets.length;
}
