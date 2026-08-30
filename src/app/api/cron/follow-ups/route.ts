import { NextResponse } from "next/server";

import { getLeadDetail } from "@/lib/admin/detail";
import { listDueFollowUps, sendFollowUp } from "@/lib/followups/repository";
import { serverEnv } from "@/lib/env";
import { tokensEqual } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sends every follow-up that has become due.
 *
 * Designed for a scheduled trigger (a Vercel cron entry, or any external
 * scheduler that can send a header). The endpoint is protected by a shared
 * secret and fails closed: with no secret configured nothing is accepted,
 * because an open endpoint here would let anyone mail this deployment's
 * entire lead list.
 *
 * Sending is capped per run. A backlog drains over several runs rather than
 * dispatching hundreds of emails at once, which is both kinder to the
 * provider's rate limits and a smaller blast radius if a rule is wrong.
 */
const MAX_PER_RUN = 25;

function authorised(request: Request): boolean {
  const secret = serverEnv.cronSecret;
  if (!secret) return false;

  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; a generic
  // scheduler can use the explicit header instead.
  const header =
    request.headers.get("x-cron-secret") ??
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";

  return header.length === secret.length && tokensEqual(header, secret);
}

export async function POST(request: Request) {
  return run(request);
}

/** Vercel Cron issues GET requests. */
export async function GET(request: Request) {
  return run(request);
}

async function run(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json(
      { error: { code: "UNAUTHORISED", message: "Rejected." } },
      { status: 401 },
    );
  }

  const due = await listDueFollowUps(MAX_PER_RUN);
  let sent = 0;
  let skipped = 0;

  for (const followUp of due) {
    // The nudge that names the candidate's biggest issue needs the finding
    // itself, which lives in the stored analysis.
    const lead =
      followUp.kind === "report_opened_no_purchase"
        ? await getLeadDetail(followUp.leadId)
        : null;

    const topFinding = lead?.analysis?.result.findings.find(
      (finding) => finding.severity !== "positive" && finding.addressable,
    );

    const result = await sendFollowUp({
      followUp,
      topFindingTitle: topFinding?.title ?? null,
    });

    if (result.sent) sent += 1;
    else skipped += 1;
  }

  return NextResponse.json(
    { due: due.length, sent, skipped },
    { headers: { "Cache-Control": "no-store" } },
  );
}
