import { NextResponse } from "next/server";

import { previewUrlFor } from "@/lib/career/previewUrl";
import {
  getLatestPreviewForLead,
  previewIdForOrder,
  recordCareerEvent,
} from "@/lib/career/repository";
import { getAppUrl } from "@/lib/appUrl";
import {
  advanceLeadStatus,
  getLeadContact,
  getOrderByReference,
  recordReportEvent,
  settleOrder,
  updateOrderFulfillment,
  type OrderRecord,
} from "@/lib/crm/repository";
import { sendLifecycleEmail } from "@/lib/email/send";
import { getServicePackage } from "@/lib/packages";
import { serverEnv } from "@/lib/env";
import { getPaymentProvider } from "@/lib/payments";
import { getAnalysisIdByToken, upsertPayment } from "@/lib/repository";
import { isValidOrderReference } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Provider-agnostic payment webhook.
 *
 * The route knows nothing about any specific provider: it reads the raw body,
 * hands it to the configured adapter to verify and normalise, and writes the
 * result. Adding Tap, Moyasar, Stripe or Lemon Squeezy means adding an
 * adapter, not editing this file.
 *
 * Two properties matter here. Verification is mandatory — an unverified
 * webhook could grant paid access for free, so an unconfigured secret rejects
 * rather than defaults open. And writes are idempotent on
 * (provider, provider_reference), because every provider retries.
 */
export async function POST(request: Request) {
  const provider = getPaymentProvider();
  const secret = serverEnv.paymentWebhookSecret;

  // Fail closed. Without a configured secret nothing can be authenticated,
  // so nothing is accepted.
  if (!secret) {
    console.warn(
      "[payments] webhook received but PAYMENT_WEBHOOK_SECRET is not set; rejecting.",
    );
    return NextResponse.json(
      { error: { code: "NOT_CONFIGURED", message: "Webhook not configured." } },
      { status: 503 },
    );
  }

  // The raw body is needed for signature verification, so it must be read as
  // text before any JSON parsing.
  const rawBody = await request.text();

  if (!provider.verifyWebhook(rawBody, request.headers, secret)) {
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Rejected." } },
      { status: 401 },
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_BODY", message: "Malformed payload." } },
      { status: 400 },
    );
  }

  const event = provider.parseWebhook(payload);
  if (!event) {
    return NextResponse.json(
      { error: { code: "UNRECOGNISED_EVENT", message: "Ignored." } },
      { status: 202 },
    );
  }

  // Prefer our own order reference: it identifies the purchase, whereas a
  // report token only identifies the person, and one person can buy twice.
  const order =
    event.orderReference && isValidOrderReference(event.orderReference)
      ? await getOrderByReference(event.orderReference)
      : null;

  const analysisId =
    order?.analysisId ??
    (event.token ? await getAnalysisIdByToken(event.token) : null);

  const stored = await upsertPayment({
    analysisId,
    leadId: order?.leadId ?? null,
    orderId: order?.id ?? null,
    provider: provider.id,
    providerReference: event.reference,
    amount: event.amount,
    currency: event.currency,
    status: event.status,
    rawPayload: payload,
  });

  // Nothing downstream may happen until the payment itself is recorded. A
  // 500 asks the provider to retry, so any side effect performed before this
  // guard would be repeated on every retry — and marking an order paid when
  // the payment row failed to write is exactly the state that must never
  // exist.
  if (!stored) {
    return NextResponse.json(
      { error: { code: "STORAGE_FAILED", message: "Retry." } },
      { status: 500 },
    );
  }

  if (order) {
    // Captured before settling: it is what distinguishes a real settlement
    // from a replay of one that already happened.
    const alreadyPaid = order.status === "paid";

    await settleOrder({
      orderId: order.id,
      status: event.status,
      provider: provider.id,
      providerReference: event.reference,
    });

    // Every provider retries, so the transition — not the notification — is
    // what gets recorded. `settleOrder` preserves the original `paid_at` and
    // `advanceLeadStatus` only moves forwards, so a replay leaves the whole
    // pipeline exactly as it was.
    if (event.status === "paid" && !alreadyPaid) {
      if (order.analysisId) {
        await recordReportEvent({
          analysisId: order.analysisId,
          leadId: order.leadId,
          type: "payment_completed",
          sessionId: null,
          metadata: { packageId: order.packageId },
        });
      }

      // An order that came from a career preview records its outcome on that
      // funnel instead, so revenue per lead is attributable to the page that
      // actually produced the sale.
      const previewId = await previewIdForOrder(order.id);
      if (previewId) {
        await recordCareerEvent({
          previewId,
          leadId: order.leadId,
          type: "payment_completed",
          metadata: { packageId: order.packageId },
        });
      }

      if (order.leadId) {
        await advanceLeadStatus(order.leadId, "paid");
      }

      await onFirstPayment(order, event.email);
    }
  }

  return NextResponse.json({ received: true });
}

/**
 * Everything that happens once, the first time an order is genuinely paid.
 *
 * Delivery of the finished CV is a human step today — there is no generator
 * that produces the paid document — so this does the two things that make a
 * manual pipeline safe rather than pretending at an automatic one:
 *
 *   1. Moves the order into `in_progress`, which is what puts it in front of
 *      the operator in the admin pipeline and on the lead's own page. An
 *      order that stays `not_started` after money has moved is a purchase
 *      nobody is looking at.
 *   2. Tells the buyer, in the language they were contacted in, that the work
 *      has started and when to expect it — using the existing
 *      `payment_confirmation` template, which promises a first version and
 *      never a download that does not exist.
 *
 * Deliberately NOT done here: writing a `deliverables` row. That table means
 * "a finished file exists", it is constrained to require a storage path or a
 * URL, and inserting a placeholder would be the system telling the operator —
 * and eventually the customer — that something had been produced when nothing
 * had. The row is written by the operator when the real document is uploaded.
 *
 * Every step is best-effort and swallows its own errors. A webhook that 500s
 * is retried by the provider, and re-running the *payment* write because an
 * *email* failed is how duplicate side effects happen.
 */
async function onFirstPayment(
  order: OrderRecord,
  webhookEmail: string | null,
): Promise<void> {
  try {
    await updateOrderFulfillment({
      orderId: order.id,
      fulfillmentStatus: "in_progress",
    });
  } catch (error) {
    console.error("[payments] could not move order into fulfilment", {
      reference: order.reference,
      error,
    });
  }

  try {
    const contact = order.leadId ? await getLeadContact(order.leadId) : null;

    // The address the buyer actually paid with wins: it is the one they just
    // typed, and a cold LinkedIn lead often has no address on file at all.
    const to = webhookEmail ?? contact?.email ?? null;
    if (!to) {
      console.warn(
        "[payments] paid order has no email to confirm to",
        order.reference,
      );
      return;
    }

    const servicePackage = await getServicePackage(order.packageId);

    /*
     * Link to their own showroom, which now renders the purchased state.
     *
     * Resolved from the lead rather than assembled from the order reference —
     * a reference identifies a purchase, not a page, and a confirmation email
     * carrying a URL that 404s is worse than one carrying no link at all.
     * Orders that came from a report rather than a showroom fall back to the
     * site root.
     */
    const preview = order.leadId
      ? await getLatestPreviewForLead(order.leadId)
      : null;

    await sendLifecycleEmail({
      to,
      name: contact?.name ?? "",
      locale: contact?.locale ?? "en",
      template: "payment_confirmation",
      url: preview ? previewUrlFor(preview) : getAppUrl(),
      packageName: servicePackage?.name ?? null,
      analysisId: order.analysisId,
    });
  } catch (error) {
    console.error("[payments] confirmation email failed", {
      reference: order.reference,
      error,
    });
  }
}
