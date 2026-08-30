import { isValidSlugSuffix } from "../tokens";

/**
 * Friendly showroom URLs.
 *
 * `/wessam-alsolami-q4m8zdh7kp3n` instead of a 32-character token. The reason
 * is commercial: this link is pasted into a LinkedIn message to a stranger,
 * and a wall of random characters reads as a tracking link or a phish.
 *
 * The privacy model is the thing to get right, and it is simple:
 *
 *   The name is decoration. The suffix is the credential.
 *
 * Lookup matches on the suffix alone. Nothing in the system can resolve a
 * name to a record, so the URL space is not a directory of the people we have
 * profiled. Three consequences fall out of that single rule, and all three
 * are requirements rather than happy accidents:
 *
 *   - Two people called Ahmed Al-Otaibi get two working URLs.
 *   - Correcting somebody's name does not break the link already sent to
 *     them; the old URL still resolves and redirects to the tidied one.
 *   - Guessing a name gets an attacker nothing at all.
 *
 * What the slug is *not* is authorisation for anything paid. It admits the
 * holder to their own preview, exactly as the token always has. Whether the
 * rewritten CV exists in the response is decided server-side from settled
 * orders, and the withheld text is never serialised into the page.
 */

/** The fallback name part, used when a name cannot be romanised. */
const FALLBACK_NAME = "career";

/** Keeps URLs short and stops a long Arabic-plus-Latin name overrunning. */
const MAX_NAME_LENGTH = 48;

/**
 * The readable half of the slug.
 *
 * First and last name only — middle names and patronymics make the URL long
 * without making it more recognisable. Diacritics are folded, everything
 * non-ASCII is dropped, and a name that romanises to nothing (a profile
 * recorded purely in Arabic script) falls back to a neutral word rather than
 * to a transliteration we would be guessing at.
 */
export function slugifyName(name: string | null): string {
  const trimmed = name?.trim();
  if (!trimmed) return FALLBACK_NAME;

  const folded = trimmed
    // Decompose so accents become separate combining marks, then drop them:
    // "Nourá" and "Noura" should not produce two different URLs.
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const parts = folded
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) return FALLBACK_NAME;

  const chosen =
    parts.length === 1
      ? [parts[0]!]
      : [parts[0]!, parts[parts.length - 1]!];

  return chosen.join("-").slice(0, MAX_NAME_LENGTH).replace(/-+$/, "");
}

/** The full path segment, as it appears in the address bar. */
export function buildSlug(name: string | null, suffix: string): string {
  return `${slugifyName(name)}-${suffix}`;
}

export interface ParsedSlug {
  /** Ignored for lookup. Kept only to decide whether to redirect. */
  namePart: string;
  /** The credential. */
  suffix: string;
}

/**
 * Splits a slug into its decorative and load-bearing halves.
 *
 * The suffix is everything after the final hyphen. That is unambiguous
 * because the name part is itself hyphen-separated lowercase alphanumerics —
 * there is no escaping to get wrong — and the suffix is then format-checked
 * before it ever reaches the database, so a malformed URL costs no query.
 *
 * Returns null for anything that is not shaped like one of our slugs, which
 * is most of the traffic a root-level dynamic route sees.
 */
export function parseSlug(slug: string): ParsedSlug | null {
  if (typeof slug !== "string") return null;

  const value = slug.trim().toLowerCase();
  // Bounded before any work: a root route is reachable by anything at all.
  if (value.length === 0 || value.length > 128) return null;
  if (!/^[a-z0-9-]+$/.test(value)) return null;

  const lastHyphen = value.lastIndexOf("-");
  if (lastHyphen <= 0) return null;

  const suffix = value.slice(lastHyphen + 1);
  const namePart = value.slice(0, lastHyphen);

  if (!namePart || !isValidSlugSuffix(suffix)) return null;

  return { namePart, suffix };
}
