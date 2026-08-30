import { NextResponse } from "next/server";

import { computeConversionScore, deriveFunnelStage } from "@/lib/career/conversion";
import {
  CLIENT_REPORTABLE_CAREER_EVENTS,
  careerEventRequestSchema,
} from "@/lib/career/events";
import {
  getPreviewByToken,
  getPreviewIdentityByToken,
  leadHasPaidOrder,
  listCareerEvents,
  recordCareerEvent,
  updateConversionScore,
} from "@/lib/career/repository";
import { advanceLeadStatus } from "@/lib/crm/repository";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";
import { isValidTokenFormat } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Career preview engagement beacon.
 *
 * Publicly reachable with only a token, which shapes every decision here: a
 * closed event enum, a strict metadata schema, only the subset of events a
 * browser can legitimately observe, and a per-token rate limit.
 *
 * It always answers 204. A tracking failure must never surface to the
 * prospect as an error, and a chatty error response would tell an attacker
 * whether a token exists.
 */
const NO_CONTENT = new NextResponse(null, {
  status: 204,
  headers: { "Cache-Control": "no-store" },
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isValidTokenFormat(token)) return NO_CONTENT;

  // Generous, because one reading session legitimately fires several section
  // events — but bounded, because this endpoint writes rows.
  const limit = checkRateLimit(
    `career-events:${token}:${getClientIdentifier(request)}`,
    { max: 40, windowMs: 10 * 60 * 1000 },
  );
  if (!limit.allowed) return NO_CONTENT;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NO_CONTENT;
  }

  const parsed = careerEventRequestSchema.safeParse(body);
  if (!parsed.success) return NO_CONTENT;

  const event = parsed.data;
  if (!CLIENT_REPORTABLE_CAREER_EVENTS.has(event.type)) return NO_CONTENT;

  const identity = await getPreviewIdentityByToken(token);
  if (!identity || identity.revoked || identity.expired) return NO_CONTENT;

  await recordCareerEvent({
    previewId: identity.previewId,
    leadId: identity.leadId,
    type: event.type,
    sessionId: event.sessionId,
    metadata: event.metadata,
  });

  // The conversion score is re-derived from the whole event history rather
  // than incremented, so it stays explainable and cannot drift.
  await rescore(token, identity.previewId, identity.leadId);

  return NO_CONTENT;
}

/**
 * Recomputes the internal score and nudges the shared lead status.
 *
 * Best-effort: a failure here costs a stale score, and losing the score is
 * strictly better than failing the prospect's page.
 */
async function rescore(
  token: string,
  previewId: string,
  leadId: string,
): Promise<void> {
  try {
    const [preview, events, hasPaidOrder] = await Promise.all([
      getPreviewByToken(token),
      listCareerEvents(previewId),
      leadHasPaidOrder(leadId),
    ]);

    if (!preview?.profile || !preview.analysis || !preview.offer) return;

    const conversion = computeConversionScore({
      profile: preview.profile,
      analysis: preview.analysis,
      offer: preview.offer,
      source: preview.source,
      events,
      hasPaidOrder,
    });

    await updateConversionScore(previewId, conversion.score);

    // The existing pipeline's own vocabulary, so a career lead and a CV lead
    // read the same way on the shared dashboard.
    const stage = deriveFunnelStage({
      previewStatus: preview.status,
      sentAt: preview.sentAt,
      events,
      conversionBand: conversion.band,
      hasPaidOrder,
      isLost: false,
    });

    if (stage === "hot" || stage === "checkout") {
      await advanceLeadStatus(leadId, "hot_lead");
    } else if (stage === "opened" || stage === "engaged") {
      await advanceLeadStatus(leadId, "report_viewed");
    }
  } catch (error) {
    console.error("[career] rescore failed", error);
  }
}
