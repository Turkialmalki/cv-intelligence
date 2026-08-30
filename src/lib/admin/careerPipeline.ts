import "server-only";

import {
  computeConversionScore,
  deriveFunnelStage,
  type ConversionBand,
  type FunnelStage,
} from "../career/conversion";
import type { CareerEventType } from "../career/events";
import { careerPresenceSchema } from "../career/analysis";
import { offerRecommendationSchema } from "../career/offer";
import { careerProfileSchema } from "../career/profile";
import { tryGetServiceClient } from "../supabase/admin";

/**
 * The revenue command centre's queries.
 *
 * Two shapes matter here and they answer different questions. The funnel
 * counters answer "where is the leak" — the ratios between stages, which is
 * what tells the operator whether to write better messages or better
 * previews. The table answers "who should I spend the next hour on".
 *
 * Everything is loaded in a bounded number of queries rather than N+1: the
 * conversion score is a per-lead computation over a small event list, and
 * issuing a query per row would make this page unusable at a few hundred
 * leads. Nothing here selects a profile's evidence corpus or a CV's extracted
 * text — the dashboard shows who is in the pipeline, never what is in their
 * documents.
 */

export interface CareerLeadRow {
  leadId: string;
  previewId: string | null;
  name: string;
  email: string;
  linkedinUrl: string | null;
  token: string | null;

  /** Their career, in one line: title and top domain. */
  careerLine: string | null;
  presenceScore: number | null;
  conversionScore: number;
  conversionBand: ConversionBand;
  stage: FunnelStage;
  previewStatus: string | null;

  views: number;
  lastViewedAt: string | null;
  sentAt: string | null;

  offerPackageId: string | null;
  offerConfidence: number | null;

  orderStatus: string | null;
  orderAmount: number | null;
  orderCurrency: string | null;

  estimatedAiCost: number;
  createdAt: string;
  updatedAt: string;
}

export interface CareerFunnelStats {
  totalLeads: number;
  previewsGenerated: number;
  previewsSent: number;
  previewsOpened: number;
  repeatVisitors: number;
  offersViewed: number;
  checkoutStarts: number;
  customers: number;

  revenue: number;
  currency: string;
  aiCost: number;

  /** Percentages, one decimal place. */
  openRate: number;
  repeatRate: number;
  offerCtr: number;
  checkoutRate: number;
  leadToCustomer: number;

  revenuePerLead: number;
  costPerLead: number;
}

export interface CareerPipelineData {
  available: boolean;
  stats: CareerFunnelStats;
  leads: CareerLeadRow[];
  needsReview: number;
}

const EMPTY_STATS: CareerFunnelStats = {
  totalLeads: 0,
  previewsGenerated: 0,
  previewsSent: 0,
  previewsOpened: 0,
  repeatVisitors: 0,
  offersViewed: 0,
  checkoutStarts: 0,
  customers: 0,
  revenue: 0,
  currency: "SAR",
  aiCost: 0,
  openRate: 0,
  repeatRate: 0,
  offerCtr: 0,
  checkoutRate: 0,
  leadToCustomer: 0,
  revenuePerLead: 0,
  costPerLead: 0,
};

const EMPTY: CareerPipelineData = {
  available: false,
  stats: EMPTY_STATS,
  leads: [],
  needsReview: 0,
};

interface PreviewRowShape {
  id: string;
  lead_id: string;
  public_token: string;
  status: string;
  source: string;
  profile: unknown;
  analysis: unknown;
  offer: unknown;
  presence_score: number | null;
  conversion_score: number | null;
  view_count: number | null;
  last_viewed_at: string | null;
  sent_at: string | null;
  estimated_ai_cost: number | string | null;
  created_at: string;
  updated_at: string;
  leads: {
    id: string;
    name: string;
    email: string;
    linkedin_url: string | null;
    status: string;
  } | null;
}

function ratio(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export async function getCareerPipeline(
  limit = 300,
): Promise<CareerPipelineData> {
  const supabase = tryGetServiceClient();
  if (!supabase) return EMPTY;

  try {
    const { data, error } = await supabase
      .from("career_previews")
      .select(
        `id, lead_id, public_token, status, source, profile, analysis, offer,
         presence_score, conversion_score, view_count, last_viewed_at, sent_at,
         estimated_ai_cost, created_at, updated_at,
         leads ( id, name, email, linkedin_url, status )`,
      )
      .neq("status", "archived")
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("[career] pipeline query failed", error);
      return EMPTY;
    }

    const rows = (data ?? []) as unknown as PreviewRowShape[];
    if (rows.length === 0) {
      return { ...EMPTY, available: true };
    }

    const previewIds = rows.map((row) => row.id);
    const leadIds = [...new Set(rows.map((row) => row.lead_id))];

    const [eventsByPreview, ordersByLead] = await Promise.all([
      loadEvents(previewIds),
      loadOrders(leadIds),
    ]);

    const leads: CareerLeadRow[] = rows.map((row) => {
      const events = eventsByPreview.get(row.id) ?? [];
      const orders = ordersByLead.get(row.lead_id) ?? [];
      const paidOrder = orders.find((order) => order.status === "paid") ?? null;
      const latestOrder = paidOrder ?? orders[0] ?? null;

      const profile = safeParse(careerProfileSchema, row.profile);
      const analysis = safeParse(careerPresenceSchema, row.analysis);
      const offer = safeParse(offerRecommendationSchema, row.offer);

      // Recomputed rather than read from the column: the stored score is a
      // cache written when the last event arrived, and an order settled by a
      // webhook does not fire a career event.
      const conversion =
        profile && analysis && offer
          ? computeConversionScore({
              profile,
              analysis,
              offer,
              source: row.source,
              events,
              hasPaidOrder: Boolean(paidOrder),
              isLost: row.leads?.status === "lost",
            })
          : null;

      const stage = deriveFunnelStage({
        previewStatus: row.status,
        sentAt: row.sent_at,
        events,
        conversionBand: conversion?.band ?? "cold",
        hasPaidOrder: Boolean(paidOrder),
        isLost: row.leads?.status === "lost",
      });

      const title = profile?.identity.currentTitle ?? null;
      const theme = profile?.inferred.careerThemes[0] ?? null;
      const careerLine =
        title && theme ? `${title} · ${theme}` : (title ?? theme ?? null);

      return {
        leadId: row.lead_id,
        previewId: row.id,
        name: row.leads?.name ?? "Unknown",
        email: row.leads?.email ?? "",
        linkedinUrl: row.leads?.linkedin_url ?? null,
        token: row.public_token,

        careerLine,
        presenceScore: row.presence_score,
        conversionScore: conversion?.score ?? row.conversion_score ?? 0,
        conversionBand: conversion?.band ?? "cold",
        stage,
        previewStatus: row.status,

        views: row.view_count ?? 0,
        lastViewedAt: row.last_viewed_at,
        sentAt: row.sent_at,

        offerPackageId: offer?.primaryOffer ?? null,
        offerConfidence: offer?.confidence ?? null,

        orderStatus: latestOrder?.status ?? null,
        orderAmount: latestOrder ? Number(latestOrder.amount) : null,
        orderCurrency: latestOrder?.currency ?? null,

        estimatedAiCost: Number(row.estimated_ai_cost ?? 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });

    const stats = buildStats(leads, eventsByPreview);

    return {
      available: true,
      stats,
      leads,
      needsReview: leads.filter((lead) => lead.previewStatus === "needs_review")
        .length,
    };
  } catch (error) {
    console.error("[career] getCareerPipeline threw", error);
    return EMPTY;
  }
}

function buildStats(
  leads: readonly CareerLeadRow[],
  eventsByPreview: Map<string, Array<{ type: CareerEventType; createdAt: string }>>,
): CareerFunnelStats {
  const totalLeads = leads.length;
  const previewsGenerated = leads.filter(
    (lead) => lead.previewStatus === "ready" || lead.previewStatus === "needs_review",
  ).length;
  const previewsSent = leads.filter((lead) => lead.sentAt !== null).length;
  const previewsOpened = leads.filter((lead) => lead.views > 0).length;

  const repeatVisitors = leads.filter((lead) => {
    const events = eventsByPreview.get(lead.previewId ?? "") ?? [];
    return events.some((event) => event.type === "preview_returned");
  }).length;

  const offersViewed = leads.filter((lead) => {
    const events = eventsByPreview.get(lead.previewId ?? "") ?? [];
    return events.some(
      (event) => event.type === "offer_viewed" || event.type === "pricing_viewed",
    );
  }).length;

  const checkoutStarts = leads.filter(
    (lead) => lead.stage === "checkout" || lead.orderStatus !== null,
  ).length;

  const paid = leads.filter((lead) => lead.orderStatus === "paid");
  const customers = paid.length;
  const revenue = paid.reduce((sum, lead) => sum + (lead.orderAmount ?? 0), 0);
  const aiCost = leads.reduce((sum, lead) => sum + lead.estimatedAiCost, 0);

  return {
    totalLeads,
    previewsGenerated,
    previewsSent,
    previewsOpened,
    repeatVisitors,
    offersViewed,
    checkoutStarts,
    customers,

    revenue: Math.round(revenue * 100) / 100,
    currency: paid[0]?.orderCurrency ?? "SAR",
    aiCost: Math.round(aiCost * 10000) / 10000,

    // Open rate is measured against previews *sent*, not previews generated:
    // an unsent preview has not had the chance to be opened, and folding it
    // into the denominator makes the outreach look worse than it is.
    openRate: ratio(previewsOpened, previewsSent),
    repeatRate: ratio(repeatVisitors, previewsOpened),
    offerCtr: ratio(offersViewed, previewsOpened),
    checkoutRate: ratio(checkoutStarts, offersViewed),
    leadToCustomer: ratio(customers, totalLeads),

    revenuePerLead:
      totalLeads > 0 ? Math.round((revenue / totalLeads) * 100) / 100 : 0,
    costPerLead:
      totalLeads > 0 ? Math.round((aiCost / totalLeads) * 10000) / 10000 : 0,
  };
}

function safeParse<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
  value: unknown,
): T | null {
  if (!value || typeof value !== "object") return null;
  const parsed = schema.safeParse(value);
  return parsed.success && parsed.data ? parsed.data : null;
}

async function loadEvents(
  previewIds: string[],
): Promise<Map<string, Array<{ type: CareerEventType; createdAt: string }>>> {
  const grouped = new Map<
    string,
    Array<{ type: CareerEventType; createdAt: string }>
  >();
  const supabase = tryGetServiceClient();
  if (!supabase || previewIds.length === 0) return grouped;

  const { data, error } = await supabase
    .from("career_events")
    .select("preview_id, event_type, created_at")
    .in("preview_id", previewIds)
    .order("created_at", { ascending: true })
    .limit(5000);

  if (error || !data) return grouped;

  for (const row of data as unknown as Array<{
    preview_id: string;
    event_type: string;
    created_at: string;
  }>) {
    const list = grouped.get(row.preview_id) ?? [];
    list.push({
      type: row.event_type as CareerEventType,
      createdAt: row.created_at,
    });
    grouped.set(row.preview_id, list);
  }

  return grouped;
}

interface OrderShape {
  lead_id: string;
  package_id: string;
  status: string;
  amount: number;
  currency: string;
  created_at: string;
}

async function loadOrders(
  leadIds: string[],
): Promise<Map<string, OrderShape[]>> {
  const grouped = new Map<string, OrderShape[]>();
  const supabase = tryGetServiceClient();
  if (!supabase || leadIds.length === 0) return grouped;

  const { data, error } = await supabase
    .from("orders")
    .select("lead_id, package_id, status, amount, currency, created_at")
    .in("lead_id", leadIds)
    .order("created_at", { ascending: false })
    .limit(2000);

  if (error || !data) return grouped;

  for (const row of data as unknown as OrderShape[]) {
    if (!row.lead_id) continue;
    const list = grouped.get(row.lead_id) ?? [];
    list.push(row);
    grouped.set(row.lead_id, list);
  }

  return grouped;
}
