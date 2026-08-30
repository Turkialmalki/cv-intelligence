import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));
const isDev = process.env.NODE_ENV !== "production";

/**
 * Optional mount point, so the app can be served at a sub-path such as
 * `turkialmalki.com/cv-intelligence` without any route in the codebase
 * knowing about it. Next rewrites its own links and asset URLs; anything
 * built by hand goes through `getAppUrl()` in src/lib/appUrl.ts, which reads
 * the same variable.
 */
const rawBasePath = process.env.NEXT_PUBLIC_BASE_PATH?.trim();
const basePath =
  rawBasePath && rawBasePath !== "/"
    ? `/${rawBasePath.replace(/^\/+|\/+$/g, "")}`
    : undefined;

/**
 * Content Security Policy.
 *
 * `unsafe-inline` for scripts is unavoidable while Next injects its own
 * bootstrap and the pre-paint locale script inline; a nonce-based policy
 * would require moving both, which is a larger change than the threat here
 * warrants. The directives that genuinely matter are still enforced:
 * `frame-ancestors 'none'` (this app is never framed), `object-src 'none'`,
 * `base-uri 'self'` and `form-action 'self'`, which together close off
 * clickjacking, plugin injection and base-tag hijacking.
 *
 * `connect-src` is pinned to the configured Supabase project rather than a
 * wildcard, so a compromised script cannot exfiltrate to an arbitrary host.
 */
function contentSecurityPolicy() {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const connect = ["'self'", supabase, isDev && "ws:"].filter(Boolean);

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    `connect-src ${connect.join(" ")}`,
  ].join("; ");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(basePath ? { basePath } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // Pinned explicitly: Next walks up looking for a lockfile, and a stray one
  // in a parent directory makes it infer the wrong root, which changes which
  // files get traced into the serverless bundle.
  outputFileTracingRoot: projectRoot,
  serverExternalPackages: ["unpdf", "mammoth"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
        ],
      },
      {
        // Reports and the admin pipeline are private. The meta tag covers
        // crawlers that render; this covers the ones that do not.
        source: "/r/:token*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        // Career previews hold someone else's professional history behind a
        // token. `/career` itself is public and indexable; everything under
        // it is not, which is why this matches a token segment rather than
        // the whole subtree.
        source: "/career/:token+",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
