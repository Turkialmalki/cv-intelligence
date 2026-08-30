import type { CVLanguage } from "./schema";
import { hasMetric, startsWithWeakOpener } from "./signals";
import { normalizeForMatch, truncate, wordCount } from "./text";

/**
 * Deterministic bullet rewriting.
 *
 * HARD RULE: this module never invents employers, titles, dates, degrees,
 * certifications, metrics or responsibilities. It may only
 *   - remove filler and weak openers that carry no information,
 *   - restate the candidate's own words in a stronger grammatical shape,
 *   - report, separately from the rewritten sentence, that a real number the
 *     candidate alone knows would strengthen it.
 * Any figure that appears in the output was present in the input, and the
 * rewritten sentence never contains a placeholder standing in for one.
 */

/**
 * The candidate-facing ask for a number only they know.
 *
 * These are deliberately *not* spliced into the rewritten sentence any more.
 * A rewrite reading "Coordinated project activities — [add measurable result]"
 * looks like unfinished work, and unfinished work is the one impression this
 * page cannot afford: the rewrite is the proof that the service is worth
 * paying for. The sentence now stands on its own using only facts the
 * candidate already wrote, and the missing number is surfaced beside it as an
 * opportunity. Nothing is invented in either half.
 */
export const METRIC_OPPORTUNITY = {
  en: "Add the measurable result of this work — a %, an amount, time saved, or the scale you handled.",
  ar: "أضف النتيجة القابلة للقياس لهذا العمل — نسبة، أو مبلغ، أو وقت موفَّر، أو حجم ما أدرته.",
} as const;

export const SUMMARY_OPPORTUNITY = {
  en: "Add one quantified achievement that differentiates you — the single strongest result you have delivered.",
  ar: "أضف إنجازاً واحداً بالأرقام يميّزك — أقوى نتيجة حققتها فعلاً.",
} as const;

/** Used when a summary was entirely cliche and nothing could be salvaged. */
export const SUMMARY_REBUILD_OPPORTUNITY = {
  en: "Write two lines: your current title + years of experience + your domain + your single strongest result.",
  ar: "اكتب سطرين: مسماك المهني الحالي + سنوات الخبرة + مجالك + أبرز نتيجة حققتها.",
} as const;

/**
 * Weak opener → neutral strong replacement. Each mapping preserves meaning;
 * none of them upgrade the candidate's actual level of responsibility.
 */
const OPENER_REPLACEMENTS: ReadonlyArray<{
  match: RegExp;
  en: string;
  ar: string;
  /**
   * Whether the English replacement still reads correctly when the words it
   * introduces are followed by a gerund. "Supported migrating the service"
   * is fine; "Owned migrating the service" is not.
   */
  gerundSafe?: boolean;
}> = [
  { match: /^responsible for\s+/i, en: "Owned", ar: "أدرت" },
  { match: /^was responsible for\s+/i, en: "Owned", ar: "أدرت" },
  { match: /^responsibilities included\s+/i, en: "Owned", ar: "أدرت" },
  { match: /^duties included\s+/i, en: "Handled", ar: "نفّذت" },
  { match: /^tasked with\s+/i, en: "Delivered", ar: "نفّذت" },
  { match: /^in charge of\s+/i, en: "Led", ar: "قدت" },
  { match: /^worked on\s+/i, en: "Delivered", ar: "نفّذت" },
  { match: /^worked with\s+/i, en: "Partnered with", ar: "تعاونت مع", gerundSafe: true },
  { match: /^helped\s+(?!to\s)/i, en: "Supported", ar: "ساهمت في", gerundSafe: true },
  { match: /^assisted (?:in|with)\s+/i, en: "Supported", ar: "ساهمت في", gerundSafe: true },
  { match: /^participated in\s+/i, en: "Contributed to", ar: "ساهمت في", gerundSafe: true },
  { match: /^involved in\s+/i, en: "Contributed to", ar: "ساهمت في", gerundSafe: true },
  { match: /^handled\s+/i, en: "Managed", ar: "أدرت" },
  { match: /^dealt with\s+/i, en: "Managed", ar: "أدرت" },
  { match: /^used\s+/i, en: "Applied", ar: "استخدمت" },
  { match: /^utilized\s+/i, en: "Applied", ar: "استخدمت" },
  { match: /^performed\s+/i, en: "Executed", ar: "نفّذت" },
  { match: /^مسؤول عن\s+/, en: "Owned", ar: "أدرت" },
  { match: /^كنت مسؤول(?:اً|ا)? عن\s+/, en: "Owned", ar: "أدرت" },
  { match: /^قمت ب/, en: "Delivered", ar: "نفّذت " },
  { match: /^عملت على\s+/, en: "Delivered", ar: "نفّذت " },
  { match: /^ساعدت في\s+/, en: "Supported", ar: "ساهمت في " },
  { match: /^شاركت في\s+/, en: "Contributed to", ar: "ساهمت في " },
];

/**
 * Gerunds that promote to a verb the rewriter is already allowed to use.
 *
 * "Responsible for leading the payments team" should become "Led the payments
 * team", not "Owned leading the payments team". Promotion is limited to this
 * table because the quality gate rejects any word a rewrite introduces that
 * is not in the rewriter's fixed vocabulary — so a general gerund-to-past
 * conjugator would produce grammatical output that is then blocked from
 * publication, which is worse than leaving the bullet alone.
 */
const GERUND_PROMOTION: Record<string, string> = {
  leading: "Led",
  managing: "Managed",
  delivering: "Delivered",
  owning: "Owned",
  executing: "Executed",
  handling: "Handled",
  applying: "Applied",
  supporting: "Supported",
};

/**
 * Words ending in -ing that are ordinary nouns rather than gerunds.
 *
 * "Owned marketing campaigns" is correct and must not be disturbed; the
 * gerund guard only exists for the verbal case.
 */
const ING_NOUNS: ReadonlySet<string> = new Set([
  "marketing", "engineering", "training", "planning", "accounting",
  "banking", "consulting", "manufacturing", "advertising", "purchasing",
  "staffing", "onboarding", "housing", "learning", "branding", "sourcing",
  "licensing", "meeting", "meetings", "briefing", "briefings",
]);

/** The leading gerund of a phrase, when it has one. */
function leadingGerund(text: string): string | null {
  const match = /^([a-z]+ing)\b/i.exec(text.trim());
  if (!match) return null;
  const word = (match[1] ?? "").toLowerCase();
  if (word.length < 5 || ING_NOUNS.has(word)) return null;
  return word;
}

const FILLER_STRIP: ReadonlyArray<RegExp> = [
  /\b(?:successfully|effectively|efficiently|actively|proactively)\s+/gi,
  /\b(?:various|several|many|different|numerous)\s+/gi,
  /\bin order to\b/gi,
  /\bas needed\b/gi,
  /\bon a daily basis\b/gi,
  // No `\b` on these: JavaScript's word boundary is defined over
  // [A-Za-z0-9_], so it can never match adjacent to an Arabic letter. With
  // the boundaries these four patterns were dead and Arabic filler was never
  // stripped. Spaces are matched explicitly instead, which is what `\b` was
  // reaching for.
  /(?:^|\s)بنجاح(?=\s|$)/g,
  /(?:^|\s)بشكل فعال(?=\s|$)/g,
  /(?:^|\s)بشكل يومي(?=\s|$)/g,
  /(?:^|\s)العديد من(?=\s|$)/g,
];

function capitalizeFirst(text: string): string {
  if (!text) return text;
  const first = text[0];
  if (!first) return text;
  return first.toUpperCase() + text.slice(1);
}

function tidy(text: string): string {
  let out = text;
  for (const re of FILLER_STRIP) out = out.replace(re, " ");
  return out
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/[.\s]+$/, "")
    .trim();
}

export interface RewriteResult {
  text: string;
  changed: boolean;
  /** Human-readable reasons, used for the before/after annotations. */
  notes: string[];
  /** True when the rewrite could go further with a figure only the candidate has. */
  needsCandidateInput: boolean;
  /**
   * The ask, kept out of {@link text}. Non-null exactly when
   * `needsCandidateInput` is true. Never contains an invented figure.
   */
  opportunity: string | null;
}

/**
 * Produces an "optimized direction" for a single bullet.
 * Returns `changed: false` when the bullet is already in good shape.
 */
export function rewriteBullet(
  original: string,
  language: CVLanguage = "en",
): RewriteResult {
  const isArabic = language === "ar";
  const notes: string[] = [];
  let text = original.trim().replace(/^[-–—•*]\s*/, "");
  let changed = false;

  const before = text;

  // 1. Replace a weak, information-free opener with a precise verb.
  for (const rule of OPENER_REPLACEMENTS) {
    if (!rule.match.test(text)) continue;

    const remainder = text.replace(rule.match, "");
    const gerund = isArabic ? null : leadingGerund(remainder);

    if (gerund) {
      const promoted = GERUND_PROMOTION[gerund];

      const tail = remainder.trim().slice(gerund.length);

      // "…leading the team and coordinating with product" has a second gerund
      // coordinated onto the first. Promoting only the first breaks the
      // parallelism — "Led the team and coordinating with product" — so the
      // opener is left alone instead.
      const hasCoordinatedGerund = /\band\s+[a-z]+ing\b/i.test(tail);

      if (promoted && !hasCoordinatedGerund) {
        // "Responsible for leading the team" → "Led the team". The gerund
        // carries the real verb, so it becomes the verb.
        text = `${promoted} ${tail.trim()}`;
        notes.push("Promoted the action to the main verb");
        changed = true;
      } else if (!promoted && rule.gerundSafe) {
        text = text.replace(rule.match, `${rule.en} `);
        notes.push("Replaced a weak opener with a concrete action verb");
        changed = true;
      }
      // Otherwise the opener is left alone: "Delivered migrating the service"
      // is worse than the candidate's own wording, and this rewrite is shown
      // to them as the finished article.
      break;
    }

    const replacement = isArabic ? rule.ar : rule.en;
    text = text.replace(rule.match, `${replacement} `);
    notes.push(
      isArabic
        ? "استُبدلت البداية الضعيفة بفعل عمل واضح"
        : "Replaced a weak opener with a concrete action verb",
    );
    changed = true;
    break;
  }

  // 2. Strip filler that adds words without adding information.
  const tidied = tidy(text);
  if (normalizeForMatch(tidied) !== normalizeForMatch(text)) {
    notes.push(
      isArabic ? "حُذفت الكلمات الحشوية" : "Removed filler wording",
    );
    changed = true;
  }
  text = tidied;

  // 3. Trim an over-long bullet at a natural clause boundary.
  if (wordCount(text) > 34) {
    const clauses = text.split(/(?<=[,;،؛])\s+/);
    let assembled = "";
    for (const clause of clauses) {
      if (wordCount(`${assembled} ${clause}`) > 30 && assembled) break;
      assembled = assembled ? `${assembled} ${clause}` : clause;
    }
    if (assembled && wordCount(assembled) < wordCount(text)) {
      text = assembled.replace(/[,;،؛]\s*$/, "");
      notes.push(
        isArabic
          ? "اختُصرت الجملة إلى طول يسهل مسحه بصريًا"
          : "Shortened to a scannable length",
      );
      changed = true;
    }
  }

  // 4. Never invent a number, and never leave a stub in the sentence. The
  //    rewrite stands on the candidate's own facts; the missing figure is
  //    reported separately so the sentence reads as finished work.
  let opportunity: string | null = null;
  if (!hasMetric(text) && wordCount(text) >= 4) {
    opportunity = isArabic ? METRIC_OPPORTUNITY.ar : METRIC_OPPORTUNITY.en;
  }

  if (!isArabic) text = capitalizeFirst(text);

  return {
    text,
    // An opportunity is a reason to show the line even when the wording
    // itself was already acceptable — "this is fine, and here is what would
    // make it strong" is the most useful thing the report can say.
    changed:
      changed ||
      opportunity !== null ||
      normalizeForMatch(text) !== normalizeForMatch(before),
    notes,
    needsCandidateInput: opportunity !== null,
    opportunity,
  };
}

/**
 * A stronger-shaped version of a professional summary built strictly from the
 * candidate's own sentences: dedupe, drop cliches, keep the informative parts.
 */
export function rewriteSummary(
  original: string,
  language: CVLanguage = "en",
): RewriteResult {
  const isArabic = language === "ar";
  const notes: string[] = [];
  const sentences = original
    .split(/(?<=[.!؟?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const CLICHES = [
    "hard working", "team player", "self motivated", "detail oriented",
    "results driven", "fast learner", "passionate about", "dynamic",
    "seeking a challenging position", "looking for an opportunity",
    "لاعب جماعي", "أعمل بجد", "شغوف", "أبحث عن فرصة", "أسعى للتميز",
  ];

  const kept: string[] = [];
  const seen = new Set<string>();
  let dropped = 0;

  for (const sentence of sentences) {
    const norm = normalizeForMatch(sentence);
    if (seen.has(norm)) {
      dropped += 1;
      continue;
    }
    const clicheRatio = CLICHES.filter((c) =>
      norm.includes(normalizeForMatch(c)),
    ).length;

    // Drop only sentences that are mostly cliche and carry no facts.
    //
    // Length alone is not evidence of content. "I am a hard working and self
    // motivated person looking for a challenging position in a good company
    // where I can use my skills" is thirty words and says nothing, and the
    // original under-16-word guard let exactly that through — so the rewrite
    // kept the whole thing and merely appended a metric prompt to it, which
    // reads as no improvement at all. Two or more cliches in one factless
    // sentence is padding regardless of how long the padding is.
    const factless = !/\d/.test(sentence);
    const words = wordCount(sentence);
    if (factless && clicheRatio > 0 && (words < 16 || clicheRatio >= 2)) {
      dropped += 1;
      continue;
    }
    seen.add(norm);
    kept.push(tidy(sentence));
  }

  if (dropped > 0) {
    notes.push(
      isArabic
        ? `حُذفت ${dropped} عبارة عامة لا تضيف معلومة`
        : `Removed ${dropped} generic sentence(s) that carried no information`,
    );
  }

  const text = kept.join(" ").trim();
  let opportunity: string | null = null;

  if (!text) {
    // Nothing survived. Do not fabricate a summary and do not dress the gap
    // up as a rewrite — say plainly that this one has to be written.
    opportunity = isArabic
      ? SUMMARY_REBUILD_OPPORTUNITY.ar
      : SUMMARY_REBUILD_OPPORTUNITY.en;
  } else if (!hasMetric(text)) {
    opportunity = isArabic ? SUMMARY_OPPORTUNITY.ar : SUMMARY_OPPORTUNITY.en;
  }

  return {
    text: truncate(text, 520),
    changed: text.trim() !== original.trim() || opportunity !== null,
    notes,
    needsCandidateInput: opportunity !== null,
    opportunity,
  };
}

/** Bullet quality tiers used in the report's teaching examples. */
export function bulletTier(bullet: string): "weak" | "better" | "excellent" {
  const quantified = hasMetric(bullet);
  const weakOpener = startsWithWeakOpener(bullet);
  const words = wordCount(bullet);
  if (weakOpener || words < 6) return "weak";
  if (quantified && words >= 8) return "excellent";
  return "better";
}
