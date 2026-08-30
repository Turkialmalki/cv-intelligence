import "server-only";

import { reportUrl } from "../appUrl";
import { careerPreviewUrl } from "../career/pipeline";
import { updateLead } from "../crm/repository";
import { sendLifecycleEmail } from "../email/send";
import type { LifecycleTemplate } from "../email/lifecycle";
import { tryGetServiceClient } from "../supabase/admin";
import {
  isFollowUpKind,
  planFollowUps,
  type FollowUpKind,
  type FollowUpState,
} from "./engine";

/**
 * Follow-up persistence and dispatch.
 *
 * The engine decides *what* should be sent; this decides *whether it has
 * been*. The unique constraint on (lead_id, kind) is what makes syncing
 * idempotent — running the planner twice cannot queue the same nudge twice,
 * even under a race, and a nudge that was already sent or cancelled is never
 * re-created.
 */

/** Which email each nudge sends. One mapping, used by manual and automatic sends alike. */
const TEMPLATE_FOR: Record<FollowUpKind, LifecycleTemplate> = {
  report_not_opened: "report_reminder",
  report_opened_no_purchase: "report_opened_no_purchase",
  checkout_abandoned: "checkout_reminder",
  delivery_followup: "delivery_followup",
  linkedin_upsell: "linkedin_upsell",
  portfolio_upsell: "portfolio_upsell",
};

export function templateForKind(kind: FollowUpKind): LifecycleTemplate {
  return TEMPLATE_FOR[kind];
}

/**
 * Brings the queue in line with what the rules say should exist.
 *
 * Only ever adds. Cancelling a nudge is an explicit admin decision, because a
 * lead who paid halfway through a sequence should not have their history
 * silently rewritten.
 */
export async function syncFollowUps(input: {
  leadId: string;
  analysisId: string | null;
  state: FollowUpState;
}): Promise<number> {
  const supabase = tryGetServiceClient();
  if (!supabase) return 0;

  const planned = planFollowUps(input.state);
  if (planned.length === 0) return 0;

  const rows = planned.map((followUp) => ({
    lead_id: input.leadId,
    analysis_id: input.analysisId,
    kind: followUp.kind,
    status: "pending",
    due_at: followUp.dueAt,
  }));

  // Conflicts against the unique constraint are the expected case on a
  // re-run, not an error.
  const { error, count } = await supabase
    .from("follow_ups")
    .upsert(rows, {
      onConflict: "lead_id,kind",
      ignoreDuplicates: true,
      count: "exact",
    });

  if (error) {
    console.error("[followups] sync failed", error);
    return 0;
  }
  return count ?? 0;
}

export interface DueFollowUp {
  id: string;
  leadId: string;
  analysisId: string | null;
  kind: FollowUpKind;
  dueAt: string;
  leadName: string;
  leadEmail: string;
  localePref: "en" | "ar";
  doNotContact: boolean;
  token: string | null;
  /** Set when the lead's page is a career preview rather than a CV report. */
  previewToken: string | null;
}

export async function listDueFollowUps(limit = 50): Promise<DueFollowUp[]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("follow_ups")
    .select(
      `id, lead_id, analysis_id, kind, due_at,
       leads ( name, email, locale_pref, do_not_contact ),
       analyses ( public_token )`,
    )
    .eq("status", "pending")
    .lte("due_at", new Date().toISOString())
    .order("due_at", { ascending: true })
    .limit(limit);

  if (error || !data) {
    if (error) console.error("[followups] listDue failed", error);
    return [];
  }

  const rows = (data as Array<Record<string, unknown>>).filter((row) =>
    isFollowUpKind(row.kind as string),
  );

  // A career lead has no analysis, so its nudge would otherwise be cancelled
  // for having nothing to link to. Resolved in one batched query rather than
  // one per row.
  const previewTokens = await loadPreviewTokens(
    rows.map((row) => row.lead_id as string),
  );

  return rows.map((row) => {
    const lead = row.leads as Record<string, unknown> | null;
    const analysis = row.analyses as Record<string, unknown> | null;
    const leadId = row.lead_id as string;
    return {
      id: row.id as string,
      leadId,
      analysisId: (row.analysis_id as string | null) ?? null,
      kind: row.kind as FollowUpKind,
      dueAt: row.due_at as string,
      leadName: (lead?.name as string) ?? "",
      leadEmail: (lead?.email as string) ?? "",
      localePref: lead?.locale_pref === "ar" ? "ar" : "en",
      doNotContact: Boolean(lead?.do_not_contact),
      token: (analysis?.public_token as string | null) ?? null,
      previewToken: previewTokens.get(leadId) ?? null,
    };
  });
}

/** Live preview tokens, keyed by lead. */
async function loadPreviewTokens(
  leadIds: readonly string[],
): Promise<Map<string, string>> {
  const tokens = new Map<string, string>();
  const supabase = tryGetServiceClient();
  const unique = [...new Set(leadIds)];
  if (!supabase || unique.length === 0) return tokens;

  const { data, error } = await supabase
    .from("career_previews")
    .select("lead_id, public_token, created_at")
    .in("lead_id", unique)
    .eq("status", "ready")
    .is("revoked_at", null)
    .order("created_at", { ascending: false });

  if (error || !data) return tokens;

  for (const row of data as Array<{ lead_id: string; public_token: string }>) {
    // Ordered newest first, so the first one seen for a lead is the live one.
    if (!tokens.has(row.lead_id)) tokens.set(row.lead_id, row.public_token);
  }

  return tokens;
}

export async function cancelFollowUp(
  followUpId: string,
  reason: string,
): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  const { error } = await supabase
    .from("follow_ups")
    .update({ status: "cancelled", cancelled_reason: reason })
    .eq("id", followUpId)
    .eq("status", "pending");

  if (error) console.error("[followups] cancel failed", error);
}

export interface SendFollowUpResult {
  sent: boolean;
  reason?: string;
}

/**
 * Sends one queued nudge.
 *
 * The do-not-contact check is repeated here even though the planner already
 * applies it, because a lead can opt out between a nudge being queued and it
 * being sent — and that is exactly the window in which getting it wrong
 * matters most. An opted-out lead's pending nudge is cancelled, not sent.
 */
export async function sendFollowUp(input: {
  followUp: DueFollowUp;
  topFindingTitle?: string | null;
  packageName?: string | null;
}): Promise<SendFollowUpResult> {
  const { followUp } = input;

  if (followUp.doNotContact) {
    await cancelFollowUp(followUp.id, "lead is marked do-not-contact");
    return { sent: false, reason: "do_not_contact" };
  }

  if (!followUp.leadEmail) {
    await cancelFollowUp(followUp.id, "no email address on file");
    return { sent: false, reason: "no_email" };
  }

  // Either page will do — what matters is that the nudge has somewhere real
  // to send them.
  const url = followUp.token
    ? reportUrl(followUp.token)
    : followUp.previewToken
      ? careerPreviewUrl(followUp.previewToken)
      : null;

  if (!url) {
    await cancelFollowUp(followUp.id, "no report or preview to link to");
    return { sent: false, reason: "no_report" };
  }

  const result = await sendLifecycleEmail({
    to: followUp.leadEmail,
    name: followUp.leadName,
    locale: followUp.localePref,
    template: templateForKind(followUp.kind),
    url,
    analysisId: followUp.analysisId,
    topFindingTitle: input.topFindingTitle ?? null,
    packageName: input.packageName ?? null,
  });

  if (!result.sent) return { sent: false, reason: result.reason };

  const supabase = tryGetServiceClient();
  if (supabase) {
    await supabase
      .from("follow_ups")
      .update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("id", followUp.id);
  }

  await updateLead(followUp.leadId, {
    lastContactedAt: new Date().toISOString(),
  });

  return { sent: true };
}
