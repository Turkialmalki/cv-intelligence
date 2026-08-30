import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Public report tokens.
 *
 * Reports are reachable by URL without an account, so the token *is* the
 * credential. It must be cryptographically random and long enough that
 * enumeration is infeasible — never a sequential id or a timestamp.
 */

/** Unambiguous alphabet: no 0/O or 1/l/I to survive being read aloud. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const TOKEN_LENGTH = 32; // ~157 bits of entropy at 31 symbols.

export function generatePublicToken(length = TOKEN_LENGTH): string {
  const alphabetLength = ALPHABET.length;
  // Reject bytes in the biased tail so every symbol is equally likely.
  const maxUnbiased = Math.floor(256 / alphabetLength) * alphabetLength - 1;
  let token = "";
  while (token.length < length) {
    const bytes = randomBytes(length * 2);
    for (const byte of bytes) {
      if (token.length >= length) break;
      if (byte > maxUnbiased) continue;
      token += ALPHABET[byte % alphabetLength];
    }
  }
  return token;
}

const TOKEN_RE = new RegExp(`^[${ALPHABET}]{16,64}$`);

export function isValidTokenFormat(token: string): boolean {
  return TOKEN_RE.test(token);
}

/** Constant-time comparison for any token equality check. */
export function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Reference for an order, echoed to the payment provider and matched back by
 * the webhook. Prefixed so it is recognisable in a provider's dashboard, and
 * random for the same reason report tokens are: it travels through third
 * parties and must not be enumerable.
 */
export function generateOrderReference(): string {
  return `ord_${generatePublicToken(20)}`;
}

const ORDER_REFERENCE_RE = new RegExp(`^ord_[${ALPHABET}]{12,48}$`);

export function isValidOrderReference(value: string): boolean {
  return ORDER_REFERENCE_RE.test(value);
}

/* -------------------------------------------------------------------------- */
/* Career showroom slugs                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The random tail of a friendly showroom URL.
 *
 * `/wessam-alsolami-q4m8zdh7kp3n` reads as a personal link, but only this
 * part is load-bearing: the lookup matches on the suffix alone and ignores
 * the name entirely. That is what keeps the URL from being a directory —
 * knowing somebody's name gets you nowhere, and two people with the same
 * name simply get different tails.
 *
 * Twelve symbols rather than the six a friendly URL suggests. At 31 symbols
 * that is ~59 bits, against ~30 bits for six — and 30 bits is inside the
 * range a script can walk. The suffix is a bearer credential for somebody
 * else's professional history, so it is sized as one; the report token's 157
 * bits is the bar this is a deliberate, bounded step down from, traded for a
 * URL a prospect will actually click in a LinkedIn message.
 */
export const SLUG_SUFFIX_LENGTH = 12;

export function generateSlugSuffix(): string {
  return generatePublicToken(SLUG_SUFFIX_LENGTH);
}

const SLUG_SUFFIX_RE = new RegExp(`^[${ALPHABET}]{10,24}$`);

export function isValidSlugSuffix(value: string): boolean {
  return SLUG_SUFFIX_RE.test(value);
}
