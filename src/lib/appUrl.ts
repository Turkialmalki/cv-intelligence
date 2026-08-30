/**
 * Resolves the public URL of the deployment.
 *
 * Two separate things matter here and are deliberately kept apart:
 *
 *   * the origin — where the app is served from;
 *   * the base path — the sub-path it is mounted at, when it is not at the
 *     root. Serving this product at `turkialmalki.com/cv-intelligence` is a
 *     supported configuration, and every emailed report link has to include
 *     that prefix or it will 404.
 *
 * Order of precedence for the origin: an explicitly configured URL always
 * wins, then Vercel's injected host, then localhost as a development-only
 * last resort. Report links are emailed, so a localhost URL escaping into an
 * email would be a real defect — never hard-code one anywhere else.
 */

/** Mount point, e.g. "/cv-intelligence". Empty when served at the root. */
export function getBasePath(): string {
  const configured = process.env.NEXT_PUBLIC_BASE_PATH?.trim();
  if (!configured || configured === "/") return "";
  return `/${configured.replace(/^\/+|\/+$/g, "")}`;
}

/** Scheme and host only, with no trailing slash and no base path. */
export function getOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const vercel =
    process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;

  return "http://localhost:3000";
}

/**
 * The absolute base every public link is built from: origin plus base path.
 *
 * If NEXT_PUBLIC_APP_URL already carries the base path — an easy mistake when
 * copying the browser's address bar — it is not appended twice.
 */
export function getAppUrl(): string {
  const origin = getOrigin();
  const basePath = getBasePath();
  if (!basePath) return origin;
  return origin.endsWith(basePath) ? origin : `${origin}${basePath}`;
}

export function reportUrl(token: string): string {
  return `${getAppUrl()}/r/${token}`;
}
