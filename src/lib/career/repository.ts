import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { tryGetServiceClient } from "../supabase/admin";
import { generatePublicToken, generateSlugSuffix } from "../tokens";

import { careerPresenceSchema, type CareerPresenceAnalysis } from "./analysis";
import type { CareerEventMetadata, CareerEventType } from "./events";
import { careerIntelligenceSchema, type CareerIntelligence } from "./intelligence";
import { offerRecommendationSchema, type OfferRecommendation } from "./offer";
import { outreachSchema, type Outreach } from "./outreach";
import { careerProfileSchema, type CareerProfile } from "./profile";
import { slugifyName } from "./slug";
import { qualityReportSchema, type QualityReport } from "./quality";
import { rewriteReportSchema, type RewriteReport } from "./rewrite/types";

/**
 * Career preview persistence.
 *
 * Same discipline as the existing CRM repository: everything runs with the
 * service role, so nothing here may be reached without the caller having
 * already authorised the request — an admin session, or a valid preview
 * token. Engagement writes are best-effort and never surface as an error to
 * the prospect; the writes that create a preview throw, because a preview
 * that was not saved has no URL to send.
 */

export type PreviewStatus =
  | "processing"
  | "ready"
  | "needs_review"
  | "failed"
  | "archived";

export interface CareerPreviewRecord {
  id: string;
  leadId: string;
  token: string;
  /**
   * Random tail of the friendly URL, and the credential it is looked up by.
   * Null only for previews created before slugs existed and not yet visited.
   */
  slugSuffix: string | null;
  /** Decorative name part. Never queried — changing it breaks no link. */
  slugName: string | null;
  status: PreviewStatus;
  source: string;
  sourceDetail: string | null;
  linkedinUrl: string | null;
  locale: "en" | "ar";

  profile: CareerProfile | null;
  analysis: CareerPresenceAnalysis | null;
  intelligence: CareerIntelligence | null;
  offer: OfferRecommendation | null;
  outreach: Outreach | null;
  quality: QualityReport | null;
  /**
   * The stored section-by-section rewrite. Null on previews generated before
   * it existed; every reader falls back to the deterministic rewriter.
   */
  rewrite: RewriteReport | null;

  presenceScore: number | null;
  conversionScore: number | null;

  viewCount: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  sentAt: string | null;
  revoked: boolean;
  expired: boolean;

  aiProvider: string;
  aiModel: string | null;
  estimatedAiCost: number;
  processingMs: number | null;

  createdAt: string;
  updatedAt: string;
}

const PREVIEW_COLUMNS = `
  id, lead_id, public_token, slug_suffix, slug_name,
  status, source, source_detail, linkedin_url,
  locale, profile, analysis, intelligence, offer, outreach, quality, rewrite,
  presence_score, conversion_score, view_count, first_viewed_at,
  last_viewed_at, sent_at, revoked_at, expires_at, ai_provider, ai_model,
  estimated_ai_cost, processing_ms, created_at, updated_at
`;

interface PreviewRow {
  id: string;
  lead_id: string;
  public_token: string;
  slug_suffix: string | null;
  slug_name: string | null;
  status: string;
  source: string;
  source_detail: string | null;
  linkedin_url: string | null;
  locale: string;
  profile: unknown;
  analysis: unknown;
  intelligence: unknown;
  offer: unknown;
  outreach: unknown;
  quality: unknown;
  rewrite: unknown;
  presence_score: number | null;
  conversion_score: number | null;
  view_count: number | null;
  first_viewed_at: string | null;
  last_viewed_at: string | null;
  sent_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  ai_provider: string | null;
  ai_model: string | null;
  estimated_ai_cost: number | string | null;
  processing_ms: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * Parses a stored JSON document, returning null rather than throwing.
 *
 * Validated on the way out as well as in, exactly as the analysis repository
 * does: a schema change must surface as a missing section the operator can
 * regenerate, never as a half-rendered page in front of a prospect.
 */
function parseDocument<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
  value: unknown,
  label: string,
  token: string,
): T | null {
  if (!value || typeof value !== "object") return null;
  // The columns default to `{}`, and a preview mid-generation legitimately
  // has sections that are not written yet. That is absence, not corruption,
  // and logging it as a validation failure trained the operator to ignore a
  // message that should only ever mean something is actually wrong.
  if (Object.keys(value as Record<string, unknown>).length === 0) return null;

  const parsed = schema.safeParse(value);
  if (!parsed.success || !parsed.data) {
    console.error(`[career] stored ${label} failed validation`, token);
    return null;
  }
  return parsed.data;
}

function toPreview(row: PreviewRow): CareerPreviewRecord {
  return {
    id: row.id,
    leadId: row.lead_id,
    token: row.public_token,
    slugSuffix: row.slug_suffix,
    slugName: row.slug_name,
    status: (row.status as PreviewStatus) ?? "processing",
    source: row.source,
    sourceDetail: row.source_detail,
    linkedinUrl: row.linkedin_url,
    locale: row.locale === "ar" ? "ar" : "en",

    profile: parseDocument(careerProfileSchema, row.profile, "profile", row.public_token),
    analysis: parseDocument(careerPresenceSchema, row.analysis, "analysis", row.public_token),
    intelligence: parseDocument(
      careerIntelligenceSchema,
      row.intelligence,
      "intelligence",
      row.public_token,
    ),
    offer: parseDocument(offerRecommendationSchema, row.offer, "offer", row.public_token),
    outreach: parseDocument(outreachSchema, row.outreach, "outreach", row.public_token),
    quality: parseDocument(qualityReportSchema, row.quality, "quality", row.public_token),
    rewrite: parseDocument(rewriteReportSchema, row.rewrite, "rewrite", row.public_token),

    presenceScore: row.presence_score,
    conversionScore: row.conversion_score,

    viewCount: row.view_count ?? 0,
    firstViewedAt: row.first_viewed_at,
    lastViewedAt: row.last_viewed_at,
    sentAt: row.sent_at,
    revoked: Boolean(row.revoked_at),
    expired: Boolean(
      row.expires_at && new Date(row.expires_at).getTime() <= Date.now(),
    ),

    aiProvider: row.ai_provider ?? "none",
    aiModel: row.ai_model,
    estimatedAiCost: Number(row.estimated_ai_cost ?? 0),
    processingMs: row.processing_ms,

    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireClient(): SupabaseClient {
  const supabase = tryGetServiceClient();
  if (!supabase) {
    throw new Error(
      "Supabase is not configured; career previews require a database.",
    );
  }
  return supabase;
}

/* -------------------------------------------------------------------------- */
/* Leads                                                                      */
/* -------------------------------------------------------------------------- */

export interface CreateCareerLeadInput {
  /** Derived from the URL slug when nothing better is known. Never blank. */
  name: string;
  /**
   * Empty string when unknown. The column is NOT NULL and every existing
   * query treats it as a string; '' already reads as "not provided" wherever
   * it is rendered, and the send paths check for it explicitly.
   */
  email: string;
  linkedinUrl: string | null;
  linkedinSlug: string | null;
  targetRole: string | null;
  localePref: "en" | "ar";
  source: string;
  adminNotes: string | null;
}

/**
 * Creates the lead, or returns the existing one for the same person.
 *
 * Reuse rather than duplicate: an operator who pastes the same URL twice a
 * month apart wants the second preview attached to the history of the first,
 * not a second row that hides the fact they have already been contacted.
 *
 * ## Matching on the email as well as the slug
 *
 * The LinkedIn slug was the only key until the batch onboarding path existed,
 * and it is absent for anybody supplied as a name, an address and pasted CV
 * text — which is most of a batch. Re-running the same file therefore created
 * a second lead, a second preview and a second `sent_at`, and the "never email
 * the same person twice" guarantee in `deliver.ts` is per preview, so it did
 * not catch it. The observable failure is somebody receiving two cold emails
 * about their own CV, which is the single worst outcome this funnel has.
 *
 * So a non-empty email is a key too. Empty string is explicitly not one: it is
 * this schema's "not provided", and matching on it would collapse every
 * address-less lead into one person.
 */
export async function createOrGetCareerLead(
  input: CreateCareerLeadInput,
): Promise<{ leadId: string; existing: boolean }> {
  const supabase = requireClient();

  if (input.linkedinSlug) {
    const { data: existing } = await supabase
      .from("leads")
      .select("id")
      .eq("linkedin_slug", input.linkedinSlug)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();

    if (existing) return { leadId: existing.id, existing: true };
  }

  const email = input.email.trim();
  if (email) {
    const { data: existing } = await supabase
      .from("leads")
      .select("id")
      // Case-insensitive: addresses are handed over in whatever case somebody
      // typed them, and `Khalid@x.com` is not a second person.
      .ilike("email", email)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();

    if (existing) return { leadId: existing.id, existing: true };
  }

  const { data, error } = await supabase
    .from("leads")
    .insert({
      name: input.name,
      email: input.email,
      linkedin_url: input.linkedinUrl,
      linkedin_slug: input.linkedinSlug,
      target_role: input.targetRole,
      locale_pref: input.localePref,
      source: input.source,
      admin_notes: input.adminNotes,
      status: "new",
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !data) throw error ?? new Error("lead insert failed");
  return { leadId: data.id, existing: false };
}

/* -------------------------------------------------------------------------- */
/* Previews                                                                   */
/* -------------------------------------------------------------------------- */

export interface SavePreviewInput {
  leadId: string;
  /** Reuse an existing preview row when regenerating, keeping its URL alive. */
  previewId?: string | null;
  status: PreviewStatus;
  source: string;
  sourceDetail: string | null;
  linkedinUrl: string | null;
  locale: "en" | "ar";
  profile: CareerProfile | null;
  analysis: CareerPresenceAnalysis | null;
  intelligence: CareerIntelligence | null;
  offer: OfferRecommendation | null;
  outreach: Outreach | null;
  quality: QualityReport | null;
  rewrite?: RewriteReport | null;
  presenceScore: number | null;
  conversionScore: number | null;
  aiProvider: string;
  aiModel: string | null;
  estimatedAiCost: number;
  processingMs: number | null;
}

/**
 * Writes a preview, reusing the row and token when one is supplied.
 *
 * Regenerating must not change the URL. The operator may already have sent it,
 * and a link that dies because they pressed "regenerate" is a lost lead.
 */
export async function savePreview(
  input: SavePreviewInput,
): Promise<CareerPreviewRecord> {
  const supabase = requireClient();

  const row = {
    lead_id: input.leadId,
    status: input.status,
    source: input.source,
    source_detail: input.sourceDetail,
    linkedin_url: input.linkedinUrl,
    locale: input.locale,
    profile: input.profile ?? {},
    analysis: input.analysis ?? {},
    intelligence: input.intelligence ?? {},
    offer: input.offer ?? {},
    outreach: input.outreach ?? {},
    quality: input.quality ?? {},
    rewrite: input.rewrite ?? {},
    presence_score: input.presenceScore,
    conversion_score: input.conversionScore,
    ai_provider: input.aiProvider,
    ai_model: input.aiModel,
    estimated_ai_cost: input.estimatedAiCost,
    processing_ms: input.processingMs,
  };

  /*
   * The decorative half of the friendly URL, kept current.
   *
   * Never an unconfirmed name: the rest of the product refuses to greet
   * somebody by a name it inferred, and putting one in their URL would be the
   * loudest possible version of the same mistake.
   */
  const slugName = slugifyName(
    input.profile?.identity.nameConfirmed
      ? input.profile.identity.name
      : null,
  );

  if (input.previewId) {
    /*
     * Regenerating refreshes the readable half and never the credential.
     *
     * That is the whole point of splitting them: an operator correcting a
     * misparsed name changes what the URL *reads* as, while the link already
     * sitting in the prospect's inbox keeps resolving. The suffix is only
     * ever written when the row does not have one — a preview created before
     * slugs existed.
     */
    const { data: existing } = await supabase
      .from("career_previews")
      .select("slug_suffix")
      .eq("id", input.previewId)
      .maybeSingle<{ slug_suffix: string | null }>();

    const { data, error } = await supabase
      .from("career_previews")
      .update({
        ...row,
        slug_name: slugName,
        ...(existing?.slug_suffix ? {} : { slug_suffix: generateSlugSuffix() }),
      })
      .eq("id", input.previewId)
      .select(PREVIEW_COLUMNS)
      .single<PreviewRow>();

    if (error || !data) throw error ?? new Error("preview update failed");
    return toPreview(data);
  }

  const { data, error } = await supabase
    .from("career_previews")
    .insert({
      ...row,
      public_token: generatePublicToken(),
      slug_suffix: generateSlugSuffix(),
      slug_name: slugName,
    })
    .select(PREVIEW_COLUMNS)
    .single<PreviewRow>();

  if (error || !data) throw error ?? new Error("preview insert failed");
  return toPreview(data);
}

/**
 * Thrown when the lookup itself failed, as opposed to finding nothing.
 *
 * The two must not be conflated. A missing preview is a 404; an unreachable
 * database is a temporary fault, and telling the holder of a valid link that
 * their page does not exist is both wrong and unrecoverable — they do not
 * try again.
 */
export class PreviewLookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewLookupError";
  }
}

/**
 * One preview, by whichever credential the reader arrived with.
 *
 * Both column paths are exact-match lookups on an indexed, unguessable random
 * value. Neither accepts a name, an email or an id — a friendly URL is only
 * friendly in its decorative half, and the half that resolves is the same
 * class of secret the token has always been.
 */
async function getPreviewBy(
  column: "public_token" | "slug_suffix" | "id",
  value: string,
): Promise<CareerPreviewRecord | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  try {
    let { data, error } = await supabase
      .from("career_previews")
      .select(PREVIEW_COLUMNS)
      .eq(column, value)
      .maybeSingle<PreviewRow>();

    /*
     * Survive a deploy that lands before its migration.
     *
     * `rewrite` arrived in 0017, and code reaches production before SQL does.
     * Without this, the window between the two turns *every* preview into a
     * 500 — including links already in a prospect's inbox — over a column
     * whose absence the application is otherwise entirely happy with: a null
     * rewrite already falls back to the deterministic rewriter and renders a
     * complete CV.
     *
     * 42703 is `undefined_column`. The retry is narrow on purpose: any other
     * failure is a real fault and still raises.
     *
     * Remove this once 0017 is applied everywhere. Until then it is the
     * difference between a migration being urgent and a migration being an
     * outage.
     */
    if (error?.code === "42703" && error.message.includes("rewrite")) {
      console.warn(
        "[career] migration 0017 not applied — reading previews without `rewrite`",
      );
      ({ data, error } = await supabase
        .from("career_previews")
        .select(PREVIEW_COLUMNS.replace(" rewrite,", ""))
        .eq(column, value)
        .maybeSingle<PreviewRow>());
    }

    if (error) {
      // Distinct from "no such preview": the credential may be perfectly
      // valid and the database merely unreachable. Conflating the two renders
      // "this page could not be found" to somebody holding a link we sent.
      console.error("[career] preview lookup query failed", {
        by: column,
        // Never the whole credential, in a log a third party may hold.
        value: `${value.slice(0, 6)}…`,
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw new PreviewLookupError(error.message);
    }

    if (!data) return null;
    return toPreview(data);
  } catch (error) {
    if (error instanceof PreviewLookupError) throw error;
    console.error("[career] preview lookup failed", error);
    throw new PreviewLookupError(
      error instanceof Error ? error.message : "unknown",
    );
  }
}

/**
 * By primary key, for callers that already hold a preview row.
 *
 * Not a credential lookup: an id is only ever obtained by something that has
 * already been authorised — an admin action, or the pipeline that just wrote
 * the row. Public traffic reaches a preview by token or slug, never by id.
 */
export async function getPreviewById(
  previewId: string,
): Promise<CareerPreviewRecord | null> {
  return getPreviewBy("id", previewId);
}

export async function getPreviewByToken(
  token: string,
): Promise<CareerPreviewRecord | null> {
  return getPreviewBy("public_token", token);
}

/**
 * The friendly URL's resolver.
 *
 * Deliberately takes the suffix alone. The caller has already thrown away the
 * name part, so there is no code path anywhere in the application that can
 * turn a person's name into their preview.
 */
export async function getPreviewBySlugSuffix(
  suffix: string,
): Promise<CareerPreviewRecord | null> {
  return getPreviewBy("slug_suffix", suffix);
}

export interface PreviewIdentity {
  previewId: string;
  leadId: string;
  revoked: boolean;
  expired: boolean;
  status: PreviewStatus;
}

/**
 * The minimum a token-scoped write needs.
 *
 * Kept separate from the full read for the same reason the report pipeline
 * does it: the beacon fires several times per page view and has no business
 * pulling a profile document out of the database to record a scroll.
 */
export async function getPreviewIdentityByToken(
  token: string,
): Promise<PreviewIdentity | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("career_previews")
    .select("id, lead_id, status, revoked_at, expires_at")
    .eq("public_token", token)
    .maybeSingle<{
      id: string;
      lead_id: string;
      status: string;
      revoked_at: string | null;
      expires_at: string | null;
    }>();

  if (error || !data) return null;

  return {
    previewId: data.id,
    leadId: data.lead_id,
    status: (data.status as PreviewStatus) ?? "processing",
    revoked: Boolean(data.revoked_at),
    expired: Boolean(
      data.expires_at && new Date(data.expires_at).getTime() <= Date.now(),
    ),
  };
}

export async function getLatestPreviewForLead(
  leadId: string,
): Promise<CareerPreviewRecord | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("career_previews")
    .select(PREVIEW_COLUMNS)
    .eq("lead_id", leadId)
    .neq("status", "archived")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<PreviewRow>();

  if (error || !data) return null;
  return toPreview(data);
}

export async function markPreviewSent(previewId: string): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;
  try {
    await supabase
      .from("career_previews")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", previewId);
  } catch (error) {
    console.error("[career] markPreviewSent failed", error);
  }
}

export async function setPreviewStatus(
  previewId: string,
  status: PreviewStatus,
): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase
    .from("career_previews")
    .update({ status })
    .eq("id", previewId);
  if (error) throw error;
}

export async function setPreviewRevoked(
  previewId: string,
  revoked: boolean,
): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase
    .from("career_previews")
    .update({ revoked_at: revoked ? new Date().toISOString() : null })
    .eq("id", previewId);
  if (error) throw error;
}

export async function updateConversionScore(
  previewId: string,
  score: number,
): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;
  try {
    await supabase
      .from("career_previews")
      .update({ conversion_score: score })
      .eq("id", previewId);
  } catch (error) {
    console.error("[career] updateConversionScore failed", error);
  }
}

/**
 * Deletes a preview and everything derived from it.
 *
 * The retention capability §20 asks for. Cascades remove the events; the lead
 * itself is left alone, because deleting a preview is a decision about a
 * document, not about a person's whole record.
 */
export async function deletePreview(previewId: string): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase
    .from("career_previews")
    .delete()
    .eq("id", previewId);
  if (error) throw error;
}

/* -------------------------------------------------------------------------- */
/* Events                                                                     */
/* -------------------------------------------------------------------------- */

export interface RecordCareerEventInput {
  previewId: string;
  leadId: string | null;
  type: CareerEventType;
  sessionId?: string | null;
  metadata?: CareerEventMetadata;
}

export async function recordCareerEvent(
  input: RecordCareerEventInput,
): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase) return;

  try {
    await supabase.from("career_events").insert({
      preview_id: input.previewId,
      lead_id: input.leadId,
      event_type: input.type,
      session_id: input.sessionId ?? null,
      metadata: input.metadata ?? {},
    });

    if (input.type === "preview_opened" || input.type === "preview_returned") {
      await bumpViewCounters(supabase, input.previewId);
    }
  } catch (error) {
    console.error("[career] recordCareerEvent failed", error);
  }
}

async function bumpViewCounters(
  supabase: SupabaseClient,
  previewId: string,
): Promise<void> {
  const { data } = await supabase
    .from("career_previews")
    .select("view_count, first_viewed_at")
    .eq("id", previewId)
    .maybeSingle<{ view_count: number; first_viewed_at: string | null }>();

  const now = new Date().toISOString();
  await supabase
    .from("career_previews")
    .update({
      view_count: (data?.view_count ?? 0) + 1,
      first_viewed_at: data?.first_viewed_at ?? now,
      last_viewed_at: now,
    })
    .eq("id", previewId);
}

export interface CareerEventRecord {
  type: CareerEventType;
  createdAt: string;
  sessionId: string | null;
  metadata: CareerEventMetadata;
}

export async function listCareerEvents(
  previewId: string,
  limit = 200,
): Promise<CareerEventRecord[]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("career_events")
    .select("event_type, created_at, session_id, metadata")
    .eq("preview_id", previewId)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error || !data) return [];

  return data.map((row) => ({
    type: row.event_type as CareerEventType,
    createdAt: row.created_at as string,
    sessionId: (row.session_id as string | null) ?? null,
    metadata: (row.metadata as CareerEventMetadata) ?? {},
  }));
}

/**
 * The preview an order came from, if any.
 *
 * A targeted query rather than a column on the shared `OrderRecord`: adding
 * `preview_id` to the order projection would make every existing checkout
 * fail on a database where migration 0008 has not been applied yet, and the
 * CV funnel must keep working regardless of this one. Fails soft for the
 * same reason.
 */
export async function previewIdForOrder(
  orderId: string,
): Promise<string | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("orders")
      .select("preview_id")
      .eq("id", orderId)
      .maybeSingle<{ preview_id: string | null }>();

    if (error || !data) return null;
    return data.preview_id;
  } catch {
    return null;
  }
}

/** Whether the lead has any settled order. Drives the "won" state. */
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

/** Package ids this lead has already paid for. */
export async function paidPackagesForLead(leadId: string): Promise<string[]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("orders")
    .select("package_id")
    .eq("lead_id", leadId)
    .eq("status", "paid");

  if (error || !data) return [];
  return data.map((row) => row.package_id as string);
}

/** The most recent CV analysis score for this lead, when one exists. */
export async function latestCvScoreForLead(
  leadId: string,
): Promise<number | null> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("analyses")
    .select("overall_score")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ overall_score: number }>();

  if (error || !data) return null;
  return data.overall_score;
}
