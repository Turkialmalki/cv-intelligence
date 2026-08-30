import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { PreviewScreen } from "@/components/career/PreviewScreen";
import { PreviewUnavailable } from "@/components/career/PreviewUnavailable";
import { canonicalPreviewPath } from "@/lib/career/previewUrl";
import { PreviewLookupError, getPreviewByToken } from "@/lib/career/repository";
import { isValidTokenFormat } from "@/lib/tokens";

/**
 * The original token URL. Kept working, permanently.
 *
 * Every preview ever sent went out as `/career/<32-char token>`, in LinkedIn
 * messages we do not control and cannot edit. Friendly URLs were added
 * alongside this route, never in place of it: a link that dies because we
 * improved our own URL scheme is a lost lead and a broken promise to somebody
 * who was told the page was theirs.
 *
 * Where the preview has a friendly slug, this redirects to it so the address
 * bar shows the nicer form — but the token remains a first-class credential
 * and resolving it never depends on the slug existing.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your career preview",
  // A private URL containing someone else's professional information. This
  // must never be indexed, and it is not the product's marketing surface.
  robots: { index: false, follow: false, nocache: true },
};

export default async function CareerPreviewByToken({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  // Reject malformed tokens before touching the database.
  if (!isValidTokenFormat(token)) notFound();

  /*
   * A failed lookup is not a missing preview.
   *
   * Absence is a 404. A fault is reported as one — logged server-side with
   * the real error, and shown to the reader as something temporary. Telling
   * the holder of a valid link that their page does not exist is both wrong
   * and unrecoverable: nobody retries a 404.
   */
  let preview: Awaited<ReturnType<typeof getPreviewByToken>>;
  try {
    preview = await getPreviewByToken(token);
  } catch (error) {
    if (!(error instanceof PreviewLookupError)) throw error;
    console.error("[career] preview lookup failed", token.slice(0, 6), error);
    return <PreviewUnavailable locale="en" variant="temporary" />;
  }

  if (!preview) notFound();

  // Prefer the friendly form when there is one. Redirected rather than
  // rendered in place so the reader can share the nicer URL onward.
  const canonical = canonicalPreviewPath(preview);
  if (canonical) permanentRedirect(canonical);

  return <PreviewScreen preview={preview} />;
}
