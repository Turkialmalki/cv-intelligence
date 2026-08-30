import type { MetadataRoute } from "next";

import { getAppUrl } from "@/lib/appUrl";

/**
 * Only the public pages. Reports and career previews are deliberately absent
 * — listing a private URL in a sitemap would defeat the point of it being
 * private, and a career preview holds someone else's professional history.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = getAppUrl();
  const lastModified = new Date();

  return [
    { url: base, lastModified, changeFrequency: "monthly", priority: 1 },
    {
      url: `${base}/scan`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${base}/career`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
  ];
}
