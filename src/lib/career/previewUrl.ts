import { getAppUrl } from "../appUrl";

/**
 * Where a showroom lives.
 *
 * Two URLs resolve to the same page and both are permanent:
 *
 *   /wessam-alsolami-q4m8zdh7kp3n   the friendly form, sent to new prospects
 *   /career/<32-char token>          the original, still held by earlier leads
 *
 * The friendly one is canonical wherever it exists. The token route redirects
 * to it, so a link sent last month lands on the nicer address without
 * breaking — which is the entire reason the slug was added as a second
 * credential rather than as a replacement for the first.
 */

/** The minimum any URL builder needs. Structural, so callers can pass a row. */
export interface PreviewUrlParts {
  token: string;
  slugSuffix: string | null;
  slugName: string | null;
}

/** Used when a profile carries no romanisable name. Mirrors `slugifyName`. */
const FALLBACK_NAME = "career";

/**
 * The friendly path, or null for a preview that has no slug yet.
 *
 * Built from the stored `slug_name` rather than re-derived from the profile:
 * the URL a prospect was sent must not silently change shape because a
 * downstream parser improved.
 */
export function canonicalPreviewPath(preview: PreviewUrlParts): string | null {
  if (!preview.slugSuffix) return null;
  return `/${preview.slugName || FALLBACK_NAME}-${preview.slugSuffix}`;
}

/** The path to link to. Falls back to the token form. */
export function previewPath(preview: PreviewUrlParts): string {
  return canonicalPreviewPath(preview) ?? `/career/${preview.token}`;
}

/** Absolute, for outreach messages and the admin panel. */
export function previewUrlFor(preview: PreviewUrlParts): string {
  return `${getAppUrl()}${previewPath(preview)}`;
}

/**
 * The token URL, for callers that only hold a token.
 *
 * The scheduled follow-up sender is the real case: it stores a token against
 * a queued message and has no reason to carry a slug. The link still lands in
 * the right place — the token route redirects to the canonical form.
 */
export function previewUrlForToken(token: string): string {
  return `${getAppUrl()}/career/${token}`;
}
