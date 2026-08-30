import { NextResponse } from "next/server";
import { z } from "zod";

import { buildFullCVDocument, renderExportText } from "@/lib/career/artifacts/fullCv";
import { grantsCvExport, isExportFormat } from "@/lib/career/entitlement";
import {
  generateIntelligence,
  sanitizeIntelligence,
} from "@/lib/career/intelligence";
import {
  getPreviewByToken,
  paidPackagesForLead,
  recordCareerEvent,
} from "@/lib/career/repository";
import { rewriteCareerDocument } from "@/lib/career/rewrite";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";
import { isValidTokenFormat } from "@/lib/tokens";

/**
 * The only way the finished CV leaves the server.
 *
 * The showroom renders the whole rebuilt CV for free, so this endpoint — not
 * the UI — *is* the paywall. Everything about how it is written follows from
 * that:
 *
 *   - the entitlement check happens before the document is built, not before
 *     it is sent, so an unpaid request never causes the export text to exist
 *     in this process at all;
 *   - it reads settled orders, never the request. The token in the body admits
 *     its holder to their own preview and has never meant anything more;
 *   - it fails with 402 and no body. A refusal that leaked a truncated
 *     document, a length, or a diff would be a paywall that pays for itself to
 *     be bypassed.
 *
 * There is no free tier of this route. There is no `?preview=true`, no
 * watermarked variant, and no sample. The free experience is the rendered
 * page; this is the file, and the file is the product.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  token: z.string().min(16).max(80),
  format: z.string().default("txt"),
});

function fail(code: string, message: string, status: number) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  // Tighter than checkout's limit. An export is expensive to produce and there
  // is no legitimate reason to request one repeatedly.
  const limit = checkRateLimit(`career-export:${getClientIdentifier(request)}`, {
    max: 10,
    windowMs: 60 * 60 * 1000,
  });
  if (!limit.allowed) {
    return fail("RATE_LIMITED", "Please try again in a few minutes.", 429);
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return fail("VALIDATION_FAILED", "Invalid request.", 400);
  }

  if (!isExportFormat(body.format)) {
    return fail("UNSUPPORTED_FORMAT", "That format is not available.", 400);
  }

  if (!isValidTokenFormat(body.token)) {
    return fail("NOT_FOUND", "Preview not found.", 404);
  }

  const preview = await getPreviewByToken(body.token);
  if (
    !preview ||
    preview.revoked ||
    preview.expired ||
    preview.status !== "ready" ||
    !preview.profile ||
    !preview.analysis ||
    !preview.intelligence
  ) {
    return fail("NOT_FOUND", "Preview not found.", 404);
  }

  /* --- The check that matters ------------------------------------------- */

  const paid = await paidPackagesForLead(preview.leadId);
  if (!grantsCvExport(paid)) {
    /*
     * 402 rather than 403.
     *
     * The caller is who they say they are and is looking at their own preview.
     * What they are missing is a purchase, and the client uses this exact
     * status to open the unlock panel rather than showing an error.
     */
    return fail(
      "PAYMENT_REQUIRED",
      "Unlock your CV to download it.",
      402,
    );
  }

  /* --- Only now is the document built ----------------------------------- */

  const intelligence = sanitizeIntelligence(
    preview.intelligence,
    preview.profile.identity.name,
  );
  const positioning = intelligence.headline.proposed.trim()
    ? intelligence
    : sanitizeIntelligence(
        generateIntelligence(preview.profile, preview.analysis),
        preview.profile.identity.name,
      );

  const rewrite = await rewriteCareerDocument(preview.profile);
  const document = buildFullCVDocument(
    preview.profile,
    positioning.headline.proposed,
    rewrite,
  );

  const text = renderExportText(document);

  await recordCareerEvent({
    previewId: preview.id,
    leadId: preview.leadId,
    type: "cv_exported",
    metadata: { format: body.format },
  });

  const filename = `${(document.name ?? "cv").replace(/[^\p{L}\p{N}]+/gu, "-")}.${body.format}`;

  /*
   * Returned as a body rather than written to storage.
   *
   * A deliverable row is a claim that a file exists, and the rule in this
   * codebase is that such a row is only ever created once one genuinely does.
   * This route hands the buyer their document directly; when a stored,
   * re-downloadable artefact is added it will write the file first and the row
   * second, never the other way round.
   */
  return new NextResponse(text, {
    status: 200,
    headers: {
      "Content-Type": `text/${body.format === "md" ? "markdown" : "plain"}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Everything that is not a POST.
 *
 * Spelled out rather than left to the framework's 405 so that a `GET` with a
 * token in the query string — the shape somebody reaches for when trying to
 * make the export happen from an address bar — is refused explicitly.
 */
export async function GET() {
  return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
}
