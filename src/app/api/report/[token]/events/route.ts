import { NextResponse } from "next/server";

import {
  CLIENT_REPORTABLE_EVENTS,
  reportEventRequestSchema,
} from "@/lib/crm/events";
import {
  advanceLeadStatus,
  leadHasPaidOrder,
  listReportEvents,
  recordReportEvent,
} from "@/lib/crm/repository";
import { computeTemperature } from "@/lib/crm/temperature";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";
import { getReportIdentityByToken } from "@/lib/repository";
import { isValidTokenFormat } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Report engagement beacon.
 *
 * Publicly reachable with only a report token, which shapes every decision
 * here: the event type is a closed enum, the metadata schema is strict, only
 * the subset of events a browser can legitimately observe is accepted, and
 * the whole endpoint is rate limited per token.
 *
 * It always answers 204. A tracking failure must never surface to the
 * candidate as an error, and a chatty error response would tell an attacker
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

  // Generous, because a single reading session legitimately fires a dozen
  // section events — but bounded, because this endpoint writes rows.
  const limit = checkRateLimit(
    `report-events:${token}:${getClientIdentifier(request)}`,
    { max: 60, windowMs: 10 * 60 * 1000 },
  );
  if (!limit.allowed) return NO_CONTENT;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NO_CONTENT;
  }

  const parsed = reportEventRequestSchema.safeParse(body);
  if (!parsed.success) return NO_CONTENT;

  const event = parsed.data;
  if (!CLIENT_REPORTABLE_EVENTS.has(event.type)) return NO_CONTENT;

  const identity = await getReportIdentityByToken(token);
  if (!identity || identity.revoked || identity.expired) return NO_CONTENT;

  await recordReportEvent({
    analysisId: identity.analysisId,
    leadId: identity.leadId,
    type: event.type,
    sessionId: event.sessionId,
    metadata: event.metadata,
  });

  // Engagement is what moves a lead through the pipeline, so the status is
  // re-derived from the full event history rather than from this one event.
  if (identity.leadId) {
    const [events, hasPaidOrder] = await Promise.all([
      listReportEvents(identity.analysisId),
      leadHasPaidOrder(identity.leadId),
    ]);
    const { temperature } = computeTemperature(events, { hasPaidOrder });

    if (temperature === "hot") {
      await advanceLeadStatus(identity.leadId, "hot_lead");
    } else if (
      event.type === "report_opened" ||
      event.type === "report_return_visit"
    ) {
      await advanceLeadStatus(identity.leadId, "report_viewed");
    }
  }

  return NO_CONTENT;
}
