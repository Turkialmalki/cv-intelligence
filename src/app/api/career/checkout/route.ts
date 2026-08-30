import { NextResponse } from "next/server";
import { z } from "zod";

import {
  getPreviewByToken,
  recordCareerEvent,
} from "@/lib/career/repository";
import { advanceLeadStatus, createOrGetPendingOrder } from "@/lib/crm/repository";
import { serverEnv } from "@/lib/env";
import { getServicePackage } from "@/lib/packages";
import { buildCheckoutUrl, isCheckoutConfigured } from "@/lib/payments";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";
import { isValidTokenFormat } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  token: z.string().min(16).max(80),
  packageId: z.string().min(1).max(64),
  locale: z.enum(["en", "ar"]).default("en"),
});

function fail(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * Starts a checkout from a career preview.
 *
 * The same commercial model as the report checkout, and deliberately the same
 * `orders` table: a sale is a sale whichever page produced it, and splitting
 * revenue across two schemas would make "revenue per lead" unanswerable.
 *
 * The amount is read from the database rather than from the request — a price
 * arriving from the browser is a price the buyer chose.
 */
export async function POST(request: Request) {
  const limit = checkRateLimit(`career-checkout:${getClientIdentifier(request)}`, {
    max: 20,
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

  if (!isValidTokenFormat(body.token)) {
    return fail("NOT_FOUND", "Preview not found.", 404);
  }

  const preview = await getPreviewByToken(body.token);
  if (
    !preview ||
    preview.revoked ||
    preview.expired ||
    preview.status !== "ready"
  ) {
    return fail("NOT_FOUND", "Preview not found.", 404);
  }

  const servicePackage = await getServicePackage(body.packageId);
  if (!servicePackage) {
    return fail("UNKNOWN_PACKAGE", "That package is not available.", 404);
  }

  if (servicePackage.price === null) {
    return fail(
      "PRICE_NOT_SET",
      "This package is not available for online purchase yet.",
      409,
    );
  }

  const order = await createOrGetPendingOrder({
    leadId: preview.leadId,
    analysisId: null,
    packageId: servicePackage.id,
    amount: servicePackage.price,
    currency: servicePackage.currency,
    provider: serverEnv.paymentProvider,
  });

  if (!order) {
    return fail(
      "ORDER_FAILED",
      "We couldn't start your checkout. Please try again.",
      500,
    );
  }

  await attachPreviewToOrder(order.id, preview.id);

  await recordCareerEvent({
    previewId: preview.id,
    leadId: preview.leadId,
    type: "checkout_started",
    metadata: { packageId: servicePackage.id },
  });

  await advanceLeadStatus(preview.leadId, "checkout_started");

  const base = servicePackage.checkoutUrl;
  const fallbackUrl = isCheckoutConfigured()
    ? buildCheckoutUrl({
        token: preview.token,
        email: null,
        name: preview.profile?.identity.name ?? null,
        targetRole: preview.profile?.identity.currentTitle ?? null,
        locale: body.locale,
        reference: order.reference,
      })
    : null;

  const url = base
    ? appendReference(base, order.reference, body.locale)
    : fallbackUrl;

  if (!url) {
    return fail(
      "CHECKOUT_NOT_CONFIGURED",
      "Online payment is not available yet. Please reply to the message you received.",
      503,
    );
  }

  return NextResponse.json(
    { url, reference: order.reference },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Records which preview produced the order.
 *
 * Best-effort: the order itself is what matters commercially, and losing the
 * attribution link is a reporting gap rather than a lost sale.
 */
async function attachPreviewToOrder(
  orderId: string,
  previewId: string,
): Promise<void> {
  const { tryGetServiceClient } = await import("@/lib/supabase/admin");
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  try {
    await supabase
      .from("orders")
      .update({ preview_id: previewId })
      .eq("id", orderId);
  } catch (error) {
    console.error("[career] attachPreviewToOrder failed", error);
  }
}

/** Adds our order reference to a package-specific hosted checkout link. */
function appendReference(
  base: string,
  reference: string,
  locale: "en" | "ar",
): string {
  try {
    const url = new URL(base);
    url.searchParams.set("ref", reference);
    url.searchParams.set("locale", locale);
    return url.toString();
  } catch {
    return base;
  }
}
