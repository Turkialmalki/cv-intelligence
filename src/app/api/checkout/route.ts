import { NextResponse } from "next/server";
import { z } from "zod";

import { advanceLeadStatus, createOrGetPendingOrder, recordReportEvent } from "@/lib/crm/repository";
import { serverEnv } from "@/lib/env";
import { getServicePackage } from "@/lib/packages";
import { buildCheckoutUrl, isCheckoutConfigured } from "@/lib/payments";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";
import { getReportByToken } from "@/lib/repository";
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
 * Starts a checkout.
 *
 * The order is created here, before the candidate leaves for the payment
 * provider, which is what makes an abandoned checkout visible in the pipeline
 * at all. The amount is read from the database rather than from the request:
 * a price arriving from the browser is a price the buyer chose.
 */
export async function POST(request: Request) {
  const limit = checkRateLimit(`checkout:${getClientIdentifier(request)}`, {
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
    return fail("NOT_FOUND", "Report not found.", 404);
  }

  const report = await getReportByToken(body.token);
  if (!report || report.revoked || report.expired) {
    return fail("NOT_FOUND", "Report not found.", 404);
  }

  const servicePackage = await getServicePackage(body.packageId);
  if (!servicePackage) {
    return fail("UNKNOWN_PACKAGE", "That package is not available.", 404);
  }

  // A package with no configured price cannot be sold self-service; the CTA
  // for it is a conversation, not a checkout.
  if (servicePackage.price === null) {
    return fail(
      "PRICE_NOT_SET",
      "This package is not available for online purchase yet.",
      409,
    );
  }

  const order = await createOrGetPendingOrder({
    leadId: report.leadId,
    analysisId: report.analysisId,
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

  await recordReportEvent({
    analysisId: report.analysisId,
    leadId: report.leadId,
    type: "checkout_started",
    sessionId: null,
    metadata: { packageId: servicePackage.id },
  });

  if (report.leadId) {
    await advanceLeadStatus(report.leadId, "checkout_started");
  }

  // A package can carry its own hosted checkout link; otherwise the global
  // one is used. Either way the order reference travels with the buyer so
  // the webhook can match the payment back to what was bought.
  const base = servicePackage.checkoutUrl;
  const checkoutUrl =
    base ?? (isCheckoutConfigured() ? buildCheckoutUrl({
      token: report.token,
      email: report.candidateEmail || null,
      name: report.candidateName,
      targetRole: report.targetRole,
      locale: body.locale,
      reference: order.reference,
    }) : null);

  if (!checkoutUrl) {
    return fail(
      "CHECKOUT_NOT_CONFIGURED",
      "Online payment is not available yet. Please reply to the email you received.",
      503,
    );
  }

  const url = base
    ? appendReference(base, order.reference, body.locale)
    : checkoutUrl;

  return NextResponse.json(
    { url, reference: order.reference },
    { headers: { "Cache-Control": "no-store" } },
  );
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
