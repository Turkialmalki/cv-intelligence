import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { tryGetServiceClient } from "../supabase/admin";
import { generateOrderReference } from "../tokens";
import type { ReportEventMetadata, ReportEventType } from "./events";
import { advanceStatus, isLeadStatus, type LeadStatus } from "./status";
import type { TemperatureSignalEvent } from "./temperature";

/**
 * CRM persistence.
 *
 * Every function here runs with the service role and must only be reached
 * from a context that has already authorised the caller — an admin session,
 * a valid report token, or a verified webhook.
 *
 * The write style follows the existing repository: the one write that matters
 * throws, everything ancillary is logged and swallowed, because losing an
 * engagement event must never cost a candidate their page load.
 */

export interface CreateLeadInput {
  name: string;
  email: string;
  linkedinUrl: string | null;
  targetRole: string | null;
  targetCompany: string | null;
  localePref: "en" | "ar";
  source: string;
  adminNotes: string | null;
}

export async function createLead(input: CreateLeadInput): Promise<string> {
  const supabase = requireClient();

  const { data, error } = await supabase
    .from("leads")
    .insert({
      name: input.name,
      email: input.email,
      linkedin_url: input.linkedinUrl,
      target_role: input.targetRole,
      target_company: input.targetCompany,
      locale_pref: input.localePref,
      source: input.source,
      admin_notes: input.adminNotes,
      status: "new",
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !data) {
    throw error ?? new Error("lead insert failed");
  }
  return data.id;
}

export interface UpdateLeadInput {
  name?: string;
  email?: string;
  linkedinUrl?: string | null;
  targetRole?: string | null;
  targetCompany?: string | null;
  localePref?: "en" | "ar";
  status?: LeadStatus;
  doNotContact?: boolean;
  adminNotes?: string | null;
  lastContactedAt?: string | null;
}

export async function updateLead(
  leadId: string,
  patch: UpdateLeadInput,
): Promise<void> {
  const supabase = requireClient();

  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.name = patch.name;
  if (patch.email !== undefined) row.email = patch.email;
  if (patch.linkedinUrl !== undefined) row.linkedin_url = patch.linkedinUrl;
  if (patch.targetRole !== undefined) row.target_role = patch.targetRole;
  if (patch.targetCompany !== undefined) row.target_company = patch.targetCompany;
  if (patch.localePref !== undefined) row.locale_pref = patch.localePref;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.doNotContact !== undefined) row.do_not_contact = patch.doNotContact;
  if (patch.adminNotes !== undefined) row.admin_notes = patch.adminNotes;
  if (patch.lastContactedAt !== undefined) {
    row.last_contacted_at = patch.lastContactedAt;
  }

  if (Object.keys(row).length === 0) return;

  const { error } = await supabase.from("leads").update(row).eq("id", leadId);
  if (error) throw error;
}

/**
 * Moves a lead forward in the pipeline, never backwards.
 *
 * Read-then-write rather than a single statement because the ordering rule
 * lives in TypeScript, where the admin UI and the follow-up engine can share
 * it. The race window is a candidate reopening a report at the same instant
 * the admin changes their status, and the loser of that race is an
 * engagement event, which is acceptable.
 */
export async function advanceLeadStatus(
  leadId: string,
  next: LeadStatus,
): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  try {
    const { data } = await supabase
      .from("leads")
      .select("status")
      .eq("id", leadId)
      .maybeSingle<{ status: string }>();

    const current: LeadStatus =
      data && isLeadStatus(data.status) ? data.status : "new";
    const target = advanceStatus(current, next);
    if (target === current) return;

    await supabase.from("leads").update({ status: target }).eq("id", leadId);
  } catch (error) {
    console.error("[crm] advanceLeadStatus failed", error);
  }
}

/* -------------------------------------------------------------------------- */
/* Report engagement                                                          */
/* -------------------------------------------------------------------------- */

export interface RecordReportEventInput {
  analysisId: string;
  leadId: string | null;
  type: ReportEventType;
  sessionId: string | null;
  metadata?: ReportEventMetadata;
}

/**
 * Appends an engagement event and keeps the denormalised counters on
 * `analyses` in step. Best-effort throughout: this is called from a beacon
 * on the candidate's report page.
 */
export async function recordReportEvent(
  input: RecordReportEventInput,
): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  try {
    await supabase.from("report_events").insert({
      analysis_id: input.analysisId,
      lead_id: input.leadId,
      event_type: input.type,
      session_id: input.sessionId,
      metadata: input.metadata ?? {},
    });

    if (input.type === "report_opened" || input.type === "report_return_visit") {
      await bumpViewCounters(supabase, input.analysisId);
    }
  } catch (error) {
    console.error("[crm] recordReportEvent failed", error);
  }
}

async function bumpViewCounters(
  supabase: SupabaseClient,
  analysisId: string,
): Promise<void> {
  const { data } = await supabase
    .from("analyses")
    .select("view_count, first_viewed_at")
    .eq("id", analysisId)
    .maybeSingle<{ view_count: number; first_viewed_at: string | null }>();

  const now = new Date().toISOString();
  await supabase
    .from("analyses")
    .update({
      view_count: (data?.view_count ?? 0) + 1,
      first_viewed_at: data?.first_viewed_at ?? now,
      last_viewed_at: now,
    })
    .eq("id", analysisId);
}

export async function markReportSent(analysisId: string): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;
  try {
    await supabase
      .from("analyses")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", analysisId);
  } catch (error) {
    console.error("[crm] markReportSent failed", error);
  }
}

/** Revokes or restores a report URL without deleting the analysis. */
export async function setReportRevoked(
  analysisId: string,
  revoked: boolean,
): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase
    .from("analyses")
    .update({ revoked_at: revoked ? new Date().toISOString() : null })
    .eq("id", analysisId);
  if (error) throw error;
}

/* -------------------------------------------------------------------------- */
/* Orders                                                                     */
/* -------------------------------------------------------------------------- */

export interface OrderRecord {
  id: string;
  reference: string;
  leadId: string | null;
  analysisId: string | null;
  packageId: string;
  amount: number;
  currency: string;
  status: string;
  fulfillmentStatus: string;
  createdAt: string;
  paidAt: string | null;
  deliveredAt: string | null;
  adminNotes: string | null;
}

interface OrderRow {
  id: string;
  reference: string;
  lead_id: string | null;
  analysis_id: string | null;
  package_id: string;
  amount: number;
  currency: string;
  status: string;
  fulfillment_status: string;
  created_at: string;
  paid_at: string | null;
  delivered_at: string | null;
  admin_notes: string | null;
}

const ORDER_COLUMNS =
  `id, reference, lead_id, analysis_id, package_id, amount, currency, status,
   fulfillment_status, created_at, paid_at, delivered_at, admin_notes`;

function toOrder(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    reference: row.reference,
    leadId: row.lead_id,
    analysisId: row.analysis_id,
    packageId: row.package_id,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    fulfillmentStatus: row.fulfillment_status,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    deliveredAt: row.delivered_at,
    adminNotes: row.admin_notes,
  };
}

/**
 * Creates a pending order at the moment checkout starts.
 *
 * Existing pending orders for the same analysis and package are reused rather
 * than duplicated, so a candidate who clicks the CTA three times produces one
 * abandoned-checkout row, not three.
 */
export async function createOrGetPendingOrder(input: {
  leadId: string | null;
  analysisId: string | null;
  packageId: string;
  amount: number;
  currency: string;
  provider: string;
}): Promise<OrderRecord | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  try {
    if (input.analysisId) {
      const { data: existing } = await supabase
        .from("orders")
        .select(ORDER_COLUMNS)
        .eq("analysis_id", input.analysisId)
        .eq("package_id", input.packageId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<OrderRow>();

      if (existing) return toOrder(existing);
    }

    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("orders")
      .insert({
        lead_id: input.leadId,
        analysis_id: input.analysisId,
        package_id: input.packageId,
        amount: input.amount,
        currency: input.currency,
        provider: input.provider,
        reference: generateOrderReference(),
        status: "pending",
        checkout_started_at: now,
      })
      .select(ORDER_COLUMNS)
      .single<OrderRow>();

    if (error || !data) throw error ?? new Error("order insert failed");
    return toOrder(data);
  } catch (error) {
    console.error("[crm] createOrGetPendingOrder failed", error);
    return null;
  }
}

export async function getOrderByReference(
  reference: string,
): Promise<OrderRecord | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("reference", reference)
    .maybeSingle<OrderRow>();

  if (error || !data) return null;
  return toOrder(data);
}

/**
 * Settles an order. Idempotent: replaying the same webhook leaves the row
 * exactly as it was, including `paid_at`.
 */
export async function settleOrder(input: {
  orderId: string;
  status: "pending" | "paid" | "failed" | "refunded" | "cancelled";
  provider: string;
  providerReference: string | null;
}): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  const patch: Record<string, unknown> = {
    status: input.status,
    provider: input.provider,
  };
  if (input.providerReference) patch.provider_reference = input.providerReference;

  if (input.status === "paid") {
    const { data } = await supabase
      .from("orders")
      .select("paid_at")
      .eq("id", input.orderId)
      .maybeSingle<{ paid_at: string | null }>();
    patch.paid_at = data?.paid_at ?? new Date().toISOString();
  }

  const { error } = await supabase
    .from("orders")
    .update(patch)
    .eq("id", input.orderId);
  if (error) console.error("[crm] settleOrder failed", error);
}

export async function updateOrderFulfillment(input: {
  orderId: string;
  fulfillmentStatus: "not_started" | "in_progress" | "ready" | "delivered";
  adminNotes?: string | null;
}): Promise<void> {
  const supabase = requireClient();

  const patch: Record<string, unknown> = {
    fulfillment_status: input.fulfillmentStatus,
  };
  if (input.adminNotes !== undefined) patch.admin_notes = input.adminNotes;
  if (input.fulfillmentStatus === "delivered") {
    patch.delivered_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from("orders")
    .update(patch)
    .eq("id", input.orderId);
  if (error) throw error;
}

/* -------------------------------------------------------------------------- */
/* Deliverables                                                               */
/* -------------------------------------------------------------------------- */

export interface DeliverableRecord {
  id: string;
  orderId: string;
  label: string;
  storagePath: string | null;
  externalUrl: string | null;
  createdAt: string;
}

export async function addDeliverable(input: {
  orderId: string;
  label: string;
  storagePath: string | null;
  externalUrl: string | null;
}): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase.from("deliverables").insert({
    order_id: input.orderId,
    label: input.label,
    storage_path: input.storagePath,
    external_url: input.externalUrl,
  });
  if (error) throw error;
}

/**
 * Just enough of a lead to write to them.
 *
 * Deliberately narrow. Fulfilment needs a name and an address; it has no
 * business pulling a whole lead record — including notes the operator wrote
 * about this person — into a webhook handler.
 */
export interface LeadContact {
  name: string | null;
  email: string | null;
  locale: "en" | "ar";
  /**
   * The lead has asked not to be contacted.
   *
   * Returned here rather than looked up separately because every caller that
   * wants an address also needs to know whether it may be used, and a consent
   * flag that has to be fetched in a second query is a consent flag somebody
   * eventually forgets to fetch.
   */
  doNotContact: boolean;
}

export async function getLeadContact(
  leadId: string,
): Promise<LeadContact | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("leads")
    .select("name, email, locale_pref, do_not_contact")
    .eq("id", leadId)
    .maybeSingle<{
      name: string | null;
      email: string | null;
      locale_pref: string | null;
      do_not_contact: boolean | null;
    }>();

  if (error || !data) return null;
  return {
    name: data.name,
    email: data.email,
    locale: data.locale_pref === "ar" ? "ar" : "en",
    // Absent reads as "do not contact". A missing column or a failed default
    // must not be the reason somebody gets mailed.
    doNotContact: data.do_not_contact ?? true,
  };
}

export async function listDeliverables(
  orderIds: string[],
): Promise<DeliverableRecord[]> {
  const supabase = tryGetServiceClient();
  if (!supabase || orderIds.length === 0) return [];

  const { data, error } = await supabase
    .from("deliverables")
    .select("id, order_id, label, storage_path, external_url, created_at")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id as string,
    orderId: row.order_id as string,
    label: row.label as string,
    storagePath: row.storage_path as string | null,
    externalUrl: row.external_url as string | null,
    createdAt: row.created_at as string,
  }));
}

function requireClient(): SupabaseClient {
  const supabase = tryGetServiceClient();
  if (!supabase) {
    throw new Error(
      "Supabase is not configured; this operation requires a database.",
    );
  }
  return supabase;
}

/* -------------------------------------------------------------------------- */
/* Engagement queries                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Every engagement event for one analysis, oldest first.
 *
 * Bounded rather than unbounded: temperature only reads a handful of signal
 * types, and a report that has genuinely been opened five hundred times is
 * already as hot as the model can express.
 */
export async function listReportEvents(
  analysisId: string,
  limit = 200,
): Promise<TemperatureSignalEvent[]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("report_events")
    .select("event_type, created_at")
    .eq("analysis_id", analysisId)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error || !data) return [];

  return data.map((row) => ({
    type: row.event_type as TemperatureSignalEvent["type"],
    createdAt: row.created_at as string,
  }));
}

/** Whether the lead has any settled order. Drives the "converted" state. */
export async function leadHasPaidOrder(leadId: string): Promise<boolean> {
  const supabase = tryGetServiceClient();
  if (!supabase) return false;

  const { count, error } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("lead_id", leadId)
    .eq("status", "paid");

  if (error) return false;
  return (count ?? 0) > 0;
}
