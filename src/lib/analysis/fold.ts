/**
 * Script-folding primitives.
 *
 * These live in their own module rather than in `text.ts` because `lexicon.ts`
 * needs them at module-evaluation time to canonicalise its own tables, and
 * `text.ts` imports `STOPWORDS` from `lexicon.ts`. Putting the folders here
 * breaks what would otherwise be an import cycle whose failure mode is a
 * temporal-dead-zone `ReferenceError` at first import — i.e. the whole engine.
 */

const ARABIC_RANGE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const ARABIC_DIACRITICS = /[ً-ْٰـ]/g;
/** Arabic-Indic (U+0660-0669) and Extended/Persian (U+06F0-06F9) digits. */
const ARABIC_INDIC_DIGITS = /[٠-٩۰-۹]/g;
/** Zero-width, bidi-control and BOM characters that break token matching. */
/**
 * Removes zero-width and bidi-control characters.
 *
 * They are invisible, they carry no meaning for matching or identity, and
 * they turn up constantly in text that has passed through an Arabic-aware
 * interface — including inside LinkedIn profile slugs, where a stray
 * right-to-left mark made an otherwise valid profile URL fail validation.
 */
export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE_CHARS, "");
}

const INVISIBLE_CHARS = /[​-‏‪-‮⁦-⁩﻿]/g;

export function containsArabic(text: string): boolean {
  return ARABIC_RANGE.test(text);
}

/**
 * Converts Arabic-Indic and Persian digits to ASCII so numeric checks work on
 * Arabic CVs.
 *
 * Both ranges matter in practice: Arabic-Indic (١٢) is what Saudi-authored
 * documents normally carry, but PDF producers and Windows locale settings
 * routinely emit the Persian range (۱۲) for the same text.
 */
export function normalizeDigits(text: string): string {
  return text.replace(ARABIC_INDIC_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}

/**
 * Folds the orthographic variants that defeat naive matching.
 *
 * The Farsi/Urdu-range characters are not academic: PDF producers routinely
 * emit U+06CC (Farsi yeh) and U+06A9 (keheh) for ordinary Arabic text, so a
 * heading like "الخبرات العملية" arrives spelled with characters that look
 * identical to a reader and compare unequal to a machine.
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(ARABIC_DIACRITICS, "")
    // Alef variants -> bare alef (U+0627)
    .replace(/[آأإٱٲٳ]/g, "ا")
    // Yeh variants (incl. alef maksura, Farsi yeh, hamza-on-yeh) -> yeh
    .replace(/[ىيیېےئٸ]/g, "ي")
    // Teh marbuta and heh variants -> heh
    .replace(/[ةھہۃۀە]/g, "ه")
    // Kaf variants (incl. keheh) -> kaf
    .replace(/[کڪګك]/g, "ك")
    // Waw variants -> waw
    .replace(/[ؤوۆۇۈ]/g, "و");
}

/** Canonical form used for every dictionary comparison in the engine. */
export function normalizeForMatch(text: string): string {
  return normalizeArabic(normalizeDigits(text))
    .toLowerCase()
    .replace(INVISIBLE_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Builds a lookup set whose members are already in canonical form.
 *
 * Every `.has()` in the engine is fed `normalizeForMatch` output, so a table
 * authored in natural spelling ("أنجزت", "مسؤول", "القيادة") is silently dead
 * on arrival — folding turns the needle into "انجزت"/"مسوول"/"القياده" and no
 * raw entry can ever match it. Canonicalising at construction makes that
 * impossible to get wrong, and keeps the source tables readable.
 */
export function foldedSet(values: Iterable<string>): Set<string> {
  const set = new Set<string>();
  for (const value of values) {
    const folded = normalizeForMatch(value);
    if (folded) set.add(folded);
  }
  return set;
}

/** List form of {@link foldedSet}, order-preserving and de-duplicated. */
export function foldedList(values: Iterable<string>): string[] {
  return [...foldedSet(values)];
}
