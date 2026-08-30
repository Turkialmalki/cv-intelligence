import type { MetadataRoute } from "next";

import { getAppUrl } from "@/lib/appUrl";

/**
 * Deny by default, allow the three public pages.
 *
 * The rule had to invert when showrooms moved to root-level friendly URLs.
 * Previously every private page lived under a known prefix — `/r/`,
 * `/career/` — and could be named in a `Disallow`. A showroom is now
 * `/wessam-alsolami-q4m8zdh7kp3n`, which shares its namespace with the
 * marketing pages, and robots.txt has no way to say "any root path except
 * these". Enumerating what is public is the only formulation that cannot be
 * outgrown by the next URL we add.
 *
 * `Allow: /$` matches the homepage exactly and nothing beneath it, so the
 * broad `Disallow: /` still covers every preview. Allow beats Disallow on
 * specificity for the crawlers that matter.
 *
 * This is defence in depth rather than the control itself. Every preview is
 * `noindex, nofollow` in its own metadata, none is reachable without an
 * unguessable credential, and none appears in the sitemap or in any listing
 * endpoint. robots.txt is advisory; those three are not.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/$", "/scan", "/career"],
      disallow: ["/"],
    },
    sitemap: `${getAppUrl()}/sitemap.xml`,
  };
}
