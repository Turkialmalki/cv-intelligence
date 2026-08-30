import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { PreviewScreen } from "@/components/career/PreviewScreen";
import { PreviewUnavailable } from "@/components/career/PreviewUnavailable";
import { canonicalPreviewPath } from "@/lib/career/previewUrl";
import {
  PreviewLookupError,
  getPreviewBySlugSuffix,
} from "@/lib/career/repository";
import { parseSlug } from "@/lib/career/slug";

/**
 * The friendly showroom URL: `/wessam-alsolami-q4m8zdh7kp3n`.
 *
 * A root-level dynamic segment, so it is reached by anything that is not a
 * real route — which is exactly why the first thing it does is a cheap format
 * check that never touches the database. Only strings shaped like one of our
 * slugs get a query; everything else is a 404 for the cost of a regex.
 *
 * ## The privacy rule
 *
 * The name in the URL is decoration and is discarded before the lookup. Only
 * the random suffix resolves anything, so:
 *
 *   - a name is never sufficient to retrieve a record;
 *   - two people with the same name both work;
 *   - correcting somebody's name does not invalidate their link — the old URL
 *     still resolves and redirects to the tidied one.
 *
 * ## What the slug is not
 *
 * It is not authorisation for paid content. It admits the holder to their own
 * preview, exactly as the token always has. What the CV contains is decided
 * in {@link PreviewScreen} from settled orders, and the withheld rewriting is
 * never serialised into the response at all.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your career preview",
  // Someone else's professional history behind a private link. Never indexed,
  // never followed, never cached by an intermediary.
  robots: { index: false, follow: false, nocache: true },
};

export default async function CareerShowroomBySlug({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const parsed = parseSlug(slug);
  if (!parsed) notFound();

  /*
   * A failed lookup is not a missing preview.
   *
   * Absence is a 404. A fault is shown as something temporary, because
   * telling the holder of a valid link that their page does not exist is
   * unrecoverable — nobody retries a 404.
   */
  let preview: Awaited<ReturnType<typeof getPreviewBySlugSuffix>>;
  try {
    // The name half of the slug is deliberately not passed.
    preview = await getPreviewBySlugSuffix(parsed.suffix);
  } catch (error) {
    if (!(error instanceof PreviewLookupError)) throw error;
    console.error("[career] slug lookup failed", parsed.suffix.slice(0, 6), error);
    return <PreviewUnavailable locale="en" variant="temporary" />;
  }

  if (!preview) notFound();

  /*
   * Tidy the address bar after a rename, without ever refusing the old URL.
   *
   * A mismatch here means the operator corrected a misparsed name since the
   * link was sent. The link still worked — that is the requirement — and the
   * reader simply ends up on the current spelling of their own name.
   */
  const canonical = canonicalPreviewPath(preview);
  if (canonical && canonical !== `/${slug.toLowerCase()}`) {
    permanentRedirect(canonical);
  }

  return <PreviewScreen preview={preview} />;
}
