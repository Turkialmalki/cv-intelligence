import "server-only";

import { LEAD_STATUSES, isLeadStatus, type LeadStatus } from "../crm/status";
import {
  computeTemperature,
  type Temperature,
  type TemperatureSignalEvent,
} from "../crm/temperature";
import { tryGetServiceClient } from "../supabase/admin";

/**
 * Admin pipeline queries.
 *
 * Every function here runs with the service role and must only be called
 * after the session email has been checked against ADMIN_EMAIL.
 *
 * Note what is deliberately absent: nothing selects `extracted_text`. The
 * dashboard shows who is in the pipeline and how they are engaging, never the
 * contents of anyone's CV.
 */

export interface PipelineLead {
  id: string;
  name: string;
  email: string;
  linkedinUrl: string | null;
  targetRole: string | null;
  targetCompany: string | null;
  status: LeadStatus;
  source: string;
  doNotContact: boolean;
  createdAt: string;
  updatedAt: string;
  lastContactedAt: string | null;

  /** Latest analysis for this lead, if one exists. */
  analysisId: string | null;
  token: string | null;
  overallScore: number | null;
  potentialScore: number | null;
  viewCount: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  reportSentAt: string | null;

  temperature: Temperature;
  temperatureScore: number;

  packageId: string | null;
  orderStatus: string | null;
  fulfillmentStatus: string | null;
  orderAmount: number | null;
  orderCurrency: string | null;
}

export interface PipelineStats {
  leads: number;
  reportsGenerated: number;
  reportsSent: number;
  reportsViewed: number;
  hotLeads: number;
  paid: number;
  revenue: number;
  currency: string;
  averageOrderValue: number;
  conversionRate: number;
  followUpsDue: number;
}

export interface PipelineData {
  available: boolean;
  stats: PipelineStats;
  leads: PipelineLead[];
  statusCounts: Record<LeadStatus, number>;
}

interface LeadRowShape {
  id: string;
  name: string;
  email: string;
  linkedin_url: string | null;
  target_role: string | null;
  target_company: string | null;
  status: string;
  source: string;
  do_not_contact: boolean;
  created_at: string;
  updated_at: string;
  last_contacted_at: string | null;
  analyses: Array<{
    id: string;
    public_token: string;
    overall_score: number;
    potential_score: number;
    view_count: number | null;
    first_viewed_at: string | null;
    last_viewed_at: string | null;
    sent_at: string | null;
    created_at: string;
  }> | null;
  orders: Array<{
    id: string;
    package_id: string;
    status: string;
    fulfillment_status: string;
    amount: number;
    currency: string;
    created_at: string;
  }> | null;
}

const EMPTY_STATUS_COUNTS = (): Record<LeadStatus, number> =>
  LEAD_STATUSES.reduce(
    (acc, status) => {
      acc[status] = 0;
      return acc;
    },
    {} as Record<LeadStatus, number>,
  );

const EMPTY: PipelineData = {
  available: false,
  stats: {
    leads: 0,
    reportsGenerated: 0,
    reportsSent: 0,
    reportsViewed: 0,
    hotLeads: 0,
    paid: 0,
    revenue: 0,
    currency: "SAR",
    averageOrderValue: 0,
    conversionRate: 0,
    followUpsDue: 0,
  },
  leads: [],
  statusCounts: EMPTY_STATUS_COUNTS(),
};

/**
 * Loads the whole pipeline in three queries rather than N+1.
 *
 * Engagement events are fetched in one batch and grouped in memory, because
 * temperature is a per-lead computation over a small event list and issuing a
 * query per row would make the dashboard unusable at a few hundred leads.
 */
export async function getPipeline(limit = 300): Promise<PipelineData> {
  const supabase = tryGetServiceClient();
  if (!supabase) return EMPTY;

  try {
    const { data, error } = await supabase
      .from("leads")
      .select(
        `id, name, email, linkedin_url, target_role, target_company, status,
         source, do_not_contact, created_at, updated_at, last_contacted_at,
         analyses ( id, public_token, overall_score, potential_score,
                    view_count, first_viewed_at, last_viewed_at, sent_at,
                    created_at ),
         orders ( id, package_id, status, fulfillment_status, amount,
                  currency, created_at )`,
      )
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("[admin] pipeline query failed", error);
      return EMPTY;
    }

    const rows = (data ?? []) as unknown as LeadRowShape[];
    const analysisIds = rows
      .flatMap((row) => row.analyses ?? [])
      .map((analysis) => analysis.id);

    const eventsByAnalysis = await loadEvents(analysisIds);

    const leads: PipelineLead[] = rows.map((row) => {
      // A lead can be re-analysed; the newest analysis is the live report.
      const analysis =
        [...(row.analyses ?? [])].sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )[0] ?? null;

      const order =
        [...(row.orders ?? [])].sort((a, b) => {
          // A settled order always outranks a pending one, then recency.
          if (a.status === "paid" && b.status !== "paid") return -1;
          if (b.status === "paid" && a.status !== "paid") return 1;
          return (
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        })[0] ?? null;

      const events = analysis ? (eventsByAnalysis.get(analysis.id) ?? []) : [];
      const { temperature, score } = computeTemperature(events, {
        hasPaidOrder: (row.orders ?? []).some((o) => o.status === "paid"),
      });

      return {
        id: row.id,
        name: row.name,
        email: row.email,
        linkedinUrl: row.linkedin_url,
        targetRole: row.target_role,
        targetCompany: row.target_company,
        status: isLeadStatus(row.status) ? row.status : "new",
        source: row.source,
        doNotContact: row.do_not_contact,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        lastContactedAt: row.last_contacted_at,
        analysisId: analysis?.id ?? null,
        token: analysis?.public_token ?? null,
        overallScore: analysis?.overall_score ?? null,
        potentialScore: analysis?.potential_score ?? null,
        viewCount: analysis?.view_count ?? 0,
        firstViewedAt: analysis?.first_viewed_at ?? null,
        lastViewedAt: analysis?.last_viewed_at ?? null,
        reportSentAt: analysis?.sent_at ?? null,
        temperature,
        temperatureScore: score,
        packageId: order?.package_id ?? null,
        orderStatus: order?.status ?? null,
        fulfillmentStatus: order?.fulfillment_status ?? null,
        orderAmount: order ? Number(order.amount) : null,
        orderCurrency: order?.currency ?? null,
      };
    });

    const paidOrders = rows
      .flatMap((row) => row.orders ?? [])
      .filter((order) => order.status === "paid");

    const revenue = paidOrders.reduce(
      (sum, order) => sum + Number(order.amount),
      0,
    );

    const { count: followUpsDue } = await supabase
      .from("follow_ups")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .lte("due_at", new Date().toISOString());

    const statusCounts = EMPTY_STATUS_COUNTS();
    for (const lead of leads) statusCounts[lead.status] += 1;

    const paidLeads = leads.filter((lead) => lead.orderStatus === "paid").length;

    return {
      available: true,
      leads,
      statusCounts,
      stats: {
        leads: leads.length,
        reportsGenerated: leads.filter((lead) => lead.analysisId !== null).length,
        reportsSent: leads.filter((lead) => lead.reportSentAt !== null).length,
        reportsViewed: leads.filter((lead) => lead.viewCount > 0).length,
        hotLeads: leads.filter((lead) => lead.temperature === "hot").length,
        paid: paidLeads,
        revenue,
        currency: paidOrders[0]?.currency ?? "SAR",
        averageOrderValue:
          paidOrders.length > 0
            ? Math.round((revenue / paidOrders.length) * 100) / 100
            : 0,
        conversionRate:
          leads.length > 0
            ? Math.round((paidLeads / leads.length) * 1000) / 10
            : 0,
        followUpsDue: followUpsDue ?? 0,
      },
    };
  } catch (error) {
    console.error("[admin] getPipeline threw", error);
    return EMPTY;
  }
}

type EventRow = { analysis_id: string; event_type: string; created_at: string };

async function loadEvents(
  analysisIds: string[],
): Promise<Map<string, TemperatureSignalEvent[]>> {
  const grouped = new Map<string, TemperatureSignalEvent[]>();
  const supabase = tryGetServiceClient();
  if (!supabase || analysisIds.length === 0) return grouped;

  const { data, error } = await supabase
    .from("report_events")
    .select("analysis_id, event_type, created_at")
    .in("analysis_id", analysisIds)
    .order("created_at", { ascending: true })
    .limit(5000);

  if (error || !data) return grouped;

  for (const row of data as unknown as EventRow[]) {
    const bucket = grouped.get(row.analysis_id) ?? [];
    bucket.push({
      type: row.event_type as TemperatureSignalEvent["type"],
      createdAt: row.created_at,
    });
    grouped.set(row.analysis_id, bucket);
  }

  return grouped;
}
