import "server-only";

import { analysisResultSchema, type AnalysisResult } from "../analysis/schema";
import { isFollowUpKind, type FollowUpKind } from "../followups/engine";
import { isLeadStatus, type LeadStatus } from "../crm/status";
import {
  computeTemperature,
  type Temperature,
  type TemperatureReason,
  type TemperatureSignalEvent,
} from "../crm/temperature";
import { parseOverrides, type ReportOverrides } from "../report/overrides";
import { tryGetServiceClient } from "../supabase/admin";

/**
 * Everything the single-lead admin view needs, in one place.
 *
 * The dashboard deliberately does not embed the candidate-facing report: the
 * admin needs an operational summary — score, engagement, order, what to do
 * next — and the report itself is one click away at its real URL, which is
 * also the only way to see exactly what the candidate sees.
 */

export interface AdminEvent {
  type: string;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface AdminOrder {
  id: string;
  reference: string;
  packageId: string;
  amount: number;
  currency: string;
  status: string;
  fulfillmentStatus: string;
  createdAt: string;
  paidAt: string | null;
  deliveredAt: string | null;
  adminNotes: string | null;
  deliverables: Array<{
    id: string;
    label: string;
    storagePath: string | null;
    externalUrl: string | null;
    createdAt: string;
  }>;
}

export interface AdminFollowUp {
  id: string;
  kind: FollowUpKind;
  status: string;
  dueAt: string;
  sentAt: string | null;
}

export interface AdminEmailEvent {
  eventType: string;
  status: string;
  recipient: string;
  createdAt: string;
  errorMessage: string | null;
}

export interface LeadDetail {
  id: string;
  name: string;
  email: string;
  linkedinUrl: string | null;
  targetRole: string | null;
  targetCompany: string | null;
  localePref: "en" | "ar";
  status: LeadStatus;
  source: string;
  doNotContact: boolean;
  adminNotes: string | null;
  createdAt: string;
  lastContactedAt: string | null;

  analysis: {
    id: string;
    token: string;
    createdAt: string;
    overallScore: number;
    potentialScore: number;
    classification: string;
    targetRole: string | null;
    hasJobDescription: boolean;
    viewCount: number;
    firstViewedAt: string | null;
    lastViewedAt: string | null;
    sentAt: string | null;
    revoked: boolean;
    result: AnalysisResult;
    overrides: ReportOverrides;
  } | null;

  temperature: Temperature;
  temperatureScore: number;
  temperatureReasons: TemperatureReason[];

  events: AdminEvent[];
  orders: AdminOrder[];
  followUps: AdminFollowUp[];
  emails: AdminEmailEvent[];
}

export async function getLeadDetail(leadId: string): Promise<LeadDetail | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  try {
    const { data: lead, error } = await supabase
      .from("leads")
      .select(
        `id, name, email, linkedin_url, target_role, target_company,
         locale_pref, status, source, do_not_contact, admin_notes,
         created_at, last_contacted_at`,
      )
      .eq("id", leadId)
      .maybeSingle();

    if (error || !lead) return null;
    const row = lead as Record<string, unknown>;

    const { data: analysisRows } = await supabase
      .from("analyses")
      .select(
        `id, public_token, created_at, overall_score, potential_score,
         classification, target_role, job_description, score_breakdown,
         view_count, first_viewed_at, last_viewed_at, sent_at, revoked_at,
         admin_overrides`,
      )
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(1);

    const analysisRow = (analysisRows ?? [])[0] as
      | Record<string, unknown>
      | undefined;

    let analysis: LeadDetail["analysis"] = null;
    if (analysisRow) {
      const parsed = analysisResultSchema.safeParse(analysisRow.score_breakdown);
      if (parsed.success) {
        analysis = {
          id: analysisRow.id as string,
          token: analysisRow.public_token as string,
          createdAt: analysisRow.created_at as string,
          overallScore: analysisRow.overall_score as number,
          potentialScore: analysisRow.potential_score as number,
          classification: analysisRow.classification as string,
          targetRole: (analysisRow.target_role as string | null) ?? null,
          hasJobDescription: Boolean(analysisRow.job_description),
          viewCount: (analysisRow.view_count as number | null) ?? 0,
          firstViewedAt: (analysisRow.first_viewed_at as string | null) ?? null,
          lastViewedAt: (analysisRow.last_viewed_at as string | null) ?? null,
          sentAt: (analysisRow.sent_at as string | null) ?? null,
          revoked: Boolean(analysisRow.revoked_at),
          result: parsed.data,
          overrides: parseOverrides(analysisRow.admin_overrides),
        };
      } else {
        console.error("[admin] stored analysis failed validation", leadId);
      }
    }

    const [eventRows, orderRows, followUpRows, emailRows] = await Promise.all([
      analysis
        ? supabase
            .from("report_events")
            .select("event_type, created_at, metadata")
            .eq("analysis_id", analysis.id)
            .order("created_at", { ascending: false })
            .limit(120)
        : Promise.resolve({ data: [] }),
      supabase
        .from("orders")
        .select(
          `id, reference, package_id, amount, currency, status,
           fulfillment_status, created_at, paid_at, delivered_at, admin_notes,
           deliverables ( id, label, storage_path, external_url, created_at )`,
        )
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false }),
      supabase
        .from("follow_ups")
        .select("id, kind, status, due_at, sent_at")
        .eq("lead_id", leadId)
        .order("due_at", { ascending: true }),
      analysis
        ? supabase
            .from("email_events")
            .select("event_type, status, recipient, created_at, error_message")
            .eq("analysis_id", analysis.id)
            .order("created_at", { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [] }),
    ]);

    const events: AdminEvent[] = (
      (eventRows.data ?? []) as Array<Record<string, unknown>>
    ).map((event) => ({
      type: event.event_type as string,
      createdAt: event.created_at as string,
      metadata: (event.metadata as Record<string, unknown>) ?? {},
    }));

    const orders: AdminOrder[] = (
      (orderRows.data ?? []) as Array<Record<string, unknown>>
    ).map((order) => ({
      id: order.id as string,
      reference: order.reference as string,
      packageId: order.package_id as string,
      amount: Number(order.amount),
      currency: order.currency as string,
      status: order.status as string,
      fulfillmentStatus: order.fulfillment_status as string,
      createdAt: order.created_at as string,
      paidAt: (order.paid_at as string | null) ?? null,
      deliveredAt: (order.delivered_at as string | null) ?? null,
      adminNotes: (order.admin_notes as string | null) ?? null,
      deliverables: (
        (order.deliverables as Array<Record<string, unknown>> | null) ?? []
      ).map((deliverable) => ({
        id: deliverable.id as string,
        label: deliverable.label as string,
        storagePath: (deliverable.storage_path as string | null) ?? null,
        externalUrl: (deliverable.external_url as string | null) ?? null,
        createdAt: deliverable.created_at as string,
      })),
    }));

    const followUps: AdminFollowUp[] = (
      (followUpRows.data ?? []) as Array<Record<string, unknown>>
    )
      .filter((followUp) => isFollowUpKind(followUp.kind as string))
      .map((followUp) => ({
        id: followUp.id as string,
        kind: followUp.kind as FollowUpKind,
        status: followUp.status as string,
        dueAt: followUp.due_at as string,
        sentAt: (followUp.sent_at as string | null) ?? null,
      }));

    const emails: AdminEmailEvent[] = (
      (emailRows.data ?? []) as Array<Record<string, unknown>>
    ).map((email) => ({
      eventType: email.event_type as string,
      status: email.status as string,
      recipient: email.recipient as string,
      createdAt: email.created_at as string,
      errorMessage: (email.error_message as string | null) ?? null,
    }));

    const signals: TemperatureSignalEvent[] = events.map((event) => ({
      type: event.type as TemperatureSignalEvent["type"],
      createdAt: event.createdAt,
    }));
    const temperature = computeTemperature(signals, {
      hasPaidOrder: orders.some((order) => order.status === "paid"),
    });

    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      linkedinUrl: (row.linkedin_url as string | null) ?? null,
      targetRole: (row.target_role as string | null) ?? null,
      targetCompany: (row.target_company as string | null) ?? null,
      localePref: row.locale_pref === "ar" ? "ar" : "en",
      status: isLeadStatus(row.status as string)
        ? (row.status as LeadStatus)
        : "new",
      source: row.source as string,
      doNotContact: Boolean(row.do_not_contact),
      adminNotes: (row.admin_notes as string | null) ?? null,
      createdAt: row.created_at as string,
      lastContactedAt: (row.last_contacted_at as string | null) ?? null,
      analysis,
      temperature: temperature.temperature,
      temperatureScore: temperature.score,
      temperatureReasons: temperature.reasons,
      events,
      orders,
      followUps,
      emails,
    };
  } catch (error) {
    console.error("[admin] getLeadDetail threw", error);
    return null;
  }
}
