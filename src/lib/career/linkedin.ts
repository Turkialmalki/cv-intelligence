/**
 * LinkedIn profile URLs.
 *
 * Parsing only — nothing here contacts LinkedIn. A public profile URL is a
 * piece of text the operator pastes, and the two useful things it carries are
 * a stable identifier for the person and, usually, their name. Both are worth
 * extracting; neither is worth pretending is confirmed.
 */

import { stripInvisible } from "../analysis/text";

const HOST_RE = /(?:^|\.)linkedin\.com$/i;

/** The vanity slug, e.g. "mohammed-al-qahtani-1a2b3c". */
export interface LinkedInRef {
  slug: string;
  /** Canonical, scheme-normalised, tracking parameters stripped. */
  url: string;
}

/**
 * Extracts the profile reference from anything the operator might paste:
 * a full URL, a bare host path, a mobile link, one with a query string.
 * Returns null for anything that is not a personal profile URL — a company
 * page or a post is not a person and must not silently become one.
 */
export function parseLinkedInProfile(input: string): LinkedInRef | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }

  if (!HOST_RE.test(url.hostname)) return null;

  // Locale-prefixed links ("linkedin.com/ar/in/…") and mobile links both
  // reduce to the same /in/<slug> path.
  const segments = url.pathname.split("/").filter(Boolean);
  const inIndex = segments.findIndex((segment) => segment.toLowerCase() === "in");
  if (inIndex === -1) return null;

  const raw = segments[inIndex + 1];
  if (!raw) return null;

  /*
   * Bidi marks are stripped before the slug is validated.
   *
   * LinkedIn embeds a right-to-left mark (U+200F) in the slugs it generates
   * for Arabic-script names, so a perfectly ordinary profile arrives as
   * ".../in/ghaidaa-emam-ifrs-holder%E2%80%8F-788554295/". The character is
   * invisible, carries no identity, and sits in General Punctuation rather
   * than the Arabic block the pattern below allows — so the URL was rejected
   * as "not a LinkedIn profile". For an operator working Arabic-speaking
   * leads that is not an edge case, it is a large share of them.
   */
  const slug = stripInvisible(decodeURIComponent(raw)).toLowerCase();

  // Slugs are conservative on purpose: percent-decoding above means anything
  // outside this set is either an encoding artefact or not a slug at all.
  if (!/^[a-z0-9؀-ۿ][a-z0-9؀-ۿ-]{1,98}$/.test(slug)) {
    return null;
  }

  /*
   * The canonical URL is built from the cleaned slug.
   *
   * The alternative — preserving the pasted segment verbatim — was tried and
   * broke the existing contract that this function returns a normalised URL
   * (it already lower-cases, which is the same kind of change). Dropping an
   * invisible mark is no more of a rewrite than dropping capitalisation, and
   * one canonical form per person is what makes stored URLs comparable.
   */
  return { slug, url: `https://www.linkedin.com/in/${slug}` };
}

export function isLinkedInProfileUrl(input: string): boolean {
  return parseLinkedInProfile(input) !== null;
}

/**
 * Words that appear in slugs but are not part of anyone's name.
 *
 * Professional credentials are the common case in this market — people put
 * their qualifications in the slug, and "Ghaidaa Emam Ifrs Holder" is not
 * anybody's name. The guess is never treated as confirmed, but it is what
 * the operator sees in the lead list, so it should read like a person.
 */
const SLUG_NOISE = new Set([
  "phd", "md", "mba", "pmp", "cfa", "cpa", "eng", "dr", "mr", "mrs", "ms",
  "prof", "official", "real", "the", "hr", "ceo", "cto", "cfo", "coo",
  // Credentials and the words people hang off them.
  "ifrs", "acca", "cma", "cia", "frm", "cisa", "cissp", "cscp", "cipd",
  "aca", "cfe", "shrm", "sphr", "holder", "certified", "licensed",
]);

/**
 * A display name guessed from the slug.
 *
 * Deliberately conservative, and deliberately never treated as confirmed.
 * "mohammed-al-qahtani-b8241a37" yields "Mohammed Al Qahtani", which is
 * almost always right and is a far better placeholder than "LinkedIn lead" —
 * but the preview will not greet anyone by it until a real source confirms
 * it, because addressing a stranger by the wrong name discredits everything
 * else on the page.
 *
 * Trailing hash segments (LinkedIn's disambiguator) are dropped: they are
 * hex-ish noise, never a name.
 */
export function displayNameFromSlug(slug: string): string | null {
  const parts = slug
    .split("-")
    .map((part) => part.trim())
    .filter(Boolean)
    // Numeric and hex-looking disambiguators.
    .filter((part) => !/^\d+$/.test(part))
    .filter((part) => !(part.length >= 6 && /\d/.test(part) && /^[a-z0-9]+$/.test(part)))
    .filter((part) => !SLUG_NOISE.has(part))
    .filter((part) => part.length >= 2);

  if (parts.length === 0 || parts.length > 5) return null;

  const name = parts
    .map((part) =>
      /[؀-ۿ]/.test(part)
        ? part
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");

  return name.length >= 3 ? name : null;
}

export function firstNameOf(fullName: string): string | null {
  const first = fullName.trim().split(/\s+/)[0];
  return first && first.length >= 2 ? first : null;
}
