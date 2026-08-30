import { normalizeForMatch } from "../../analysis/text";
import { introducedWords } from "../quality";

/**
 * The gate every rewritten line passes before it can reach a customer.
 *
 * This is the file that makes the rest of the feature safe to ship. A CV is
 * not marketing copy: if a rewrite promotes "supported the migration" into
 * "led a team of twelve", the person carries that sentence into an interview
 * and is asked about a team that never existed. They are the one who gets
 * caught, not us. So the rule is not "prefer grounded output" — it is that an
 * ungrounded line is *discarded*, and the person's own wording is shown
 * instead.
 *
 * ## Why containment rather than a judge
 *
 * The check is mechanical: the rewrite may reorder, cut and connect, but every
 * content word in it must already appear in the source, or be one of a small
 * fixed set of connectives and verbs. That is a much stronger guarantee than
 * asking a model whether it invented anything, and it holds when the model is
 * confidently wrong — which is exactly the case a second model call is worst
 * at catching.
 *
 * A model judge still has a job here, but it is second: see `audit.ts`. This
 * runs first, always, and does not require a network call or an API key.
 *
 * ## Thin sources say less
 *
 * There is no path through this file that fills a gap. A source with two vague
 * bullets yields two vague bullets, slightly tightened. The alternative —
 * inventing a plausible third — is the failure mode the whole product would be
 * judged on.
 */

export type GroundingFailure =
  /** A content word the source does not support. The invented-fact case. */
  | "invented_word"
  /** A figure that appears nowhere in the source. The most costly case. */
  | "invented_number"
  /** Rewrote its way to nothing, or to a fragment. */
  | "too_short"
  /** Ran long enough to have padded rather than tightened. */
  | "too_long"
  /** Marketing register, placeholders, or model scaffolding. */
  | "register";

export interface GroundingIssue {
  section: string;
  failure: GroundingFailure;
  detail: string;
}

/** Figures, percentages and currency amounts. */
const NUMBER_RE = /\d+(?:[.,]\d+)?/g;

/**
 * Register that disqualifies a line outright.
 *
 * Kept deliberately short and specific. A long banned-word list starts
 * rejecting the person's own vocabulary, and the source is allowed to say
 * whatever it says — this list only catches wording *we* would have added.
 */
const BANNED = [
  "impressive",
  "passionate",
  "dynamic professional",
  "leverage",
  "synergy",
  "in today's",
  "competitive market",
  "results-driven",
  "proven track record",
  "unlock your potential",
  "delve",
  "tapestry",
  "testament to",
  "as an ai",
  "i cannot",
  "here is the",
  "here's the",
];

/** Model scaffolding and unfilled templates. Never acceptable output. */
const PLACEHOLDER_RE =
  /\[(?:add|insert|your|xx+|tbd|todo|metric|number)[^\]]*\]|\{\{[^}]*\}\}|\bundefined\b|\bNaN\b|\[object Object\]/i;

export interface VerifyOptions {
  /** Identifier used in the issue list. */
  section: string;
  /** Shortest acceptable result, in characters. */
  minLength?: number;
  /** Longest acceptable result, in characters. */
  maxLength?: number;
  /**
   * Extra text the rewrite may draw on beyond `source`.
   *
   * A summary is allowed to mention an employer named in the experience
   * section, so the caller widens the corpus rather than the rule.
   */
  corpus?: string;
}

export interface VerifyResult {
  ok: boolean;
  issues: GroundingIssue[];
}

/**
 * Whether a rewritten line is safe to publish.
 *
 * Never throws and never repairs. A caller that gets `ok: false` falls back to
 * the source wording; there is no partial acceptance, because half of an
 * ungrounded sentence is still an ungrounded sentence.
 */
export function verifyRewrite(
  source: string,
  candidate: string,
  options: VerifyOptions,
): VerifyResult {
  const { section, minLength = 12, maxLength = 400 } = options;
  const issues: GroundingIssue[] = [];
  const trimmed = candidate.trim();

  const fail = (failure: GroundingFailure, detail: string) => {
    issues.push({ section, failure, detail });
  };

  if (trimmed.length < minLength) {
    fail("too_short", `${trimmed.length} characters`);
    return { ok: false, issues };
  }

  if (trimmed.length > maxLength) {
    fail("too_long", `${trimmed.length} characters`);
  }

  const lowered = trimmed.toLowerCase();
  for (const phrase of BANNED) {
    if (lowered.includes(phrase)) fail("register", phrase);
  }
  if (PLACEHOLDER_RE.test(trimmed)) {
    fail("register", "placeholder or model scaffolding");
  }

  // The containment rule, against the source plus any corpus the caller
  // widened it with. `introducedWords` already exempts the permitted
  // connectives and verbs, so this is the same standard the deterministic
  // rewriter is held to — which is what makes enabling a model here a
  // wording decision rather than a risk decision.
  const grounds = options.corpus ? `${source}\n${options.corpus}` : source;
  const invented = introducedWords(grounds, trimmed);
  if (invented.length > 0) {
    fail("invented_word", invented.slice(0, 6).join(", "));
  }

  // Numbers are checked separately and more strictly than words: a figure is
  // the single most damaging thing to get wrong on a CV, and `introducedWords`
  // discards tokens shorter than three characters, so "40%" would slip past it.
  const sourceNumbers = new Set(
    (grounds.match(NUMBER_RE) ?? []).map((value) => value.replace(/[.,]$/, "")),
  );
  const inventedNumbers = (trimmed.match(NUMBER_RE) ?? [])
    .map((value) => value.replace(/[.,]$/, ""))
    .filter((value) => !sourceNumbers.has(value));

  if (inventedNumbers.length > 0) {
    fail("invented_number", inventedNumbers.join(", "));
  }

  return { ok: issues.length === 0, issues };
}

/**
 * Whether the rewrite still names what the source named.
 *
 * The mirror image of the containment rule. Containment stops the rewrite
 * *adding* an employer; this stops it silently *dropping* one — a failure that
 * reads perfectly well and is only visible next to the original. A CV missing
 * an employer is as broken as one that invented a job.
 *
 * Only proper nouns are checked. Ordinary words are the rewriter's to cut,
 * which is most of what tightening a bullet means.
 */
export function retainsEntities(
  source: string,
  candidate: string,
  entities: ReadonlyArray<string | null>,
): string[] {
  const haystack = normalizeForMatch(candidate);
  const sourceText = normalizeForMatch(source);

  return entities
    .filter((entity): entity is string => Boolean(entity?.trim()))
    .filter((entity) => {
      const needle = normalizeForMatch(entity);
      if (!needle) return false;
      // Only an entity the source actually stated can be dropped by rewriting
      // it. One that was never there is not this check's business.
      if (!sourceText.includes(needle)) return false;
      return !haystack.includes(needle);
    });
}
