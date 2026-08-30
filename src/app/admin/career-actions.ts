"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/guard";
import { displayNameFromSlug, parseLinkedInProfile } from "@/lib/career/linkedin";
import {
  careerPreviewUrl,
  generateCareerPreview,
  type PipelineStep,
} from "@/lib/career/pipeline";
import {
  createOrGetCareerLead,
  deletePreview,
  getLatestPreviewForLead,
  markPreviewSent,
  recordCareerEvent,
  setPreviewRevoked,
  setPreviewStatus,
} from "@/lib/career/repository";
import { advanceLeadStatus, updateLead } from "@/lib/crm/repository";
import { serverEnv } from "@/lib/env";
import type { FollowUpKind } from "@/lib/followups/engine";
import { syncFollowUps } from "@/lib/followups/repository";
import { tryGetServiceClient } from "@/lib/supabase/admin";

/**
 * Career lead server actions.
 *
 * Every action starts with `requireAdmin()`, which throws unless the session
 * email matches ADMIN_EMAIL. That is the authorisation boundary — the
 * service-role client underneath bypasses RLS entirely, so nothing here may
 * run before that check.
 *
 * Results are returned as a discriminated value rather than thrown, because a
 * thrown server action in production shows a generic digest and loses the
 * reason the operator needs.
 */

export interface CareerActionResult {
  ok: boolean;
  message: string;
  leadId?: string;
  previewToken?: string;
  previewUrl?: string;
  steps?: PipelineStep[];
  /** Set when the operator has to supply something before this can proceed. */
  needs?: { kind: string; title: string; detail: string };
  status?: string;
}

function failure(message: string): CareerActionResult {
  return { ok: false, message };
}

async function guard(): Promise<CareerActionResult | null> {
  try {
    await requireAdmin();
    return null;
  } catch {
    return failure("Not authorised.");
  }
}

/* -------------------------------------------------------------------------- */
/* The one-input flow                                                         */
/* -------------------------------------------------------------------------- */

const generateSchema = z.object({
  linkedinUrl: z.string().trim().min(1, "A LinkedIn profile URL is required."),
  profileText: z.string().max(120_000).optional(),
  targetRole: z.string().trim().max(160).optional(),
  email: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(4000).optional(),
  locale: z.enum(["en", "ar"]).default("en"),
  source: z.string().trim().max(40).default("linkedin"),
});

/**
 * Paste a LinkedIn URL, get a preview.
 *
 * The whole operator workflow in one call: resolve or create the lead,
 * acquire the profile, analyse it, generate the intelligence, choose the
 * offer, mint the preview, write the outreach. If acquisition cannot be
 * completed the lead is still created and the action returns exactly what is
 * needed to finish — a half-created lead the operator has to clean up by hand
 * is worse than no lead.
 */
export async function generateFromLinkedInAction(
  formData: FormData,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const parsed = generateSchema.safeParse({
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    profileText: formData.get("profileText") ?? "",
    targetRole: formData.get("targetRole") ?? "",
    email: formData.get("email") ?? "",
    notes: formData.get("notes") ?? "",
    locale: formData.get("locale") === "ar" ? "ar" : "en",
    source: formData.get("source") ?? "linkedin",
  });

  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Please check the form.");
  }

  const input = parsed.data;
  const ref = parseLinkedInProfile(input.linkedinUrl);
  if (!ref) {
    return failure(
      "That doesn't look like a LinkedIn profile URL. It should look like linkedin.com/in/someone.",
    );
  }

  // A name derived from the slug is a placeholder, not a fact: it gives the
  // pipeline a sensible display name while `nameConfirmed` stays false, so
  // the preview will not greet anyone by it until a real source states it.
  const derivedName = displayNameFromSlug(ref.slug);

  try {
    const { leadId, existing } = await createOrGetCareerLead({
      name: derivedName ?? "LinkedIn lead",
      email: input.email?.trim() ?? "",
      linkedinUrl: ref.url,
      linkedinSlug: ref.slug,
      targetRole: input.targetRole?.trim() || null,
      localePref: input.locale,
      source: input.source,
      adminNotes: input.notes?.trim() || null,
    });

    // A returning lead may have arrived with new details worth keeping.
    if (existing) {
      await updateLead(leadId, {
        ...(input.targetRole?.trim() ? { targetRole: input.targetRole.trim() } : {}),
        ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      });
    }

    const existingPreview = await getLatestPreviewForLead(leadId);

    const result = await generateCareerPreview({
      leadId,
      previewId: existingPreview?.id ?? null,
      linkedinUrl: ref.url,
      linkedinSlug: ref.slug,
      pastedProfileText: input.profileText?.trim() || null,
      locale: input.locale,
      source: input.source,
      senderName: senderName(),
      known: {
        name: derivedName,
        nameConfirmed: false,
        targetRole: input.targetRole?.trim() || null,
      },
    });

    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${leadId}`);

    if (!result.ok || !result.preview) {
      return {
        ok: false,
        leadId,
        steps: result.steps,
        message: result.message,
        needs: result.fallback
          ? {
              kind: result.fallback.kind,
              title: result.fallback.title,
              detail: result.fallback.detail,
            }
          : undefined,
      };
    }

    await advanceLeadStatus(leadId, "report_ready");

    return {
      ok: true,
      leadId,
      previewToken: result.preview.token,
      previewUrl: result.previewUrl ?? careerPreviewUrl(result.preview.token),
      steps: result.steps,
      status: result.preview.status,
      message: result.message,
    };
  } catch (error) {
    console.error("[career] generate failed", error);
    return failure(
      "Could not generate the preview. Is the database reachable and migration 0008 applied?",
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Regenerate                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Regenerates in place, keeping the same URL.
 *
 * The operator may already have sent the link, so a regeneration that minted
 * a new token would silently kill a live conversation.
 */
export async function regeneratePreviewAction(
  leadId: string,
  formData: FormData,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const profileText = String(formData.get("profileText") ?? "").trim();
  const locale = formData.get("locale") === "ar" ? "ar" : "en";

  try {
    const existing = await getLatestPreviewForLead(leadId);

    const result = await generateCareerPreview({
      leadId,
      previewId: existing?.id ?? null,
      linkedinUrl: existing?.linkedinUrl ?? null,
      pastedProfileText: profileText || null,
      locale,
      source: existing?.source ?? "linkedin",
      senderName: senderName(),
      known: {
        name: existing?.profile?.identity.name ?? null,
        nameConfirmed: existing?.profile?.identity.nameConfirmed ?? false,
      },
    });

    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/leads");

    if (!result.ok || !result.preview) {
      return {
        ok: false,
        message: result.message,
        steps: result.steps,
        needs: result.fallback
          ? {
              kind: result.fallback.kind,
              title: result.fallback.title,
              detail: result.fallback.detail,
            }
          : undefined,
      };
    }

    return {
      ok: true,
      previewToken: result.preview.token,
      previewUrl: result.previewUrl ?? undefined,
      steps: result.steps,
      status: result.preview.status,
      message: result.message,
    };
  } catch (error) {
    console.error("[career] regenerate failed", error);
    return failure("Could not regenerate the preview.");
  }
}

/* -------------------------------------------------------------------------- */
/* Lifecycle                                                                  */
/* -------------------------------------------------------------------------- */

export async function markPreviewSentAction(
  leadId: string,
  previewId: string,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await markPreviewSent(previewId);
    await recordCareerEvent({ previewId, leadId, type: "preview_sent" });
    await advanceLeadStatus(leadId, "report_sent");
    await updateLead(leadId, { lastContactedAt: new Date().toISOString() });

    const queued = await queueCareerFollowUps(leadId, previewId);

    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/leads");
    return {
      ok: true,
      message: queued
        ? "Marked as sent. Email follow-ups queued."
        : "Marked as sent. No email on file, so nothing is queued — use the follow-up message above when it's time.",
    };
  } catch (error) {
    console.error("[career] markPreviewSent failed", error);
    return failure("Could not mark it as sent.");
  }
}

/**
 * Publishes a preview the quality gate held back.
 *
 * Deliberately an explicit, separate action rather than a status dropdown.
 * The gate blocked it for a stated reason, and overriding that should feel
 * like a decision the operator is making rather than a field they are
 * editing.
 */
export async function approvePreviewAction(
  leadId: string,
  previewId: string,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await setPreviewStatus(previewId, "ready");
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/leads");
    return { ok: true, message: "Published. The preview URL is now live." };
  } catch (error) {
    console.error("[career] approvePreview failed", error);
    return failure("Could not publish it.");
  }
}

export async function setPreviewRevokedAction(
  leadId: string,
  previewId: string,
  revoked: boolean,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await setPreviewRevoked(previewId, revoked);
    revalidatePath(`/admin/leads/${leadId}`);
    return {
      ok: true,
      message: revoked ? "Link revoked." : "Link restored.",
    };
  } catch (error) {
    console.error("[career] setPreviewRevoked failed", error);
    return failure("Could not change the link's status.");
  }
}

export async function archivePreviewAction(
  leadId: string,
  previewId: string,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await setPreviewStatus(previewId, "archived");
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/leads");
    return { ok: true, message: "Archived." };
  } catch (error) {
    console.error("[career] archivePreview failed", error);
    return failure("Could not archive it.");
  }
}

/**
 * Permanent deletion, for a retention or erasure request.
 *
 * Removes the preview and, by cascade, its events. The lead row survives:
 * deleting a preview is a decision about a document, and erasing the record
 * that someone was ever contacted is a different decision the operator should
 * make deliberately.
 */
export async function deletePreviewAction(
  leadId: string,
  previewId: string,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await deletePreview(previewId);
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/leads");
    return { ok: true, message: "Preview and its engagement data deleted." };
  } catch (error) {
    console.error("[career] deletePreview failed", error);
    return failure("Could not delete it.");
  }
}

/**
 * Queues the email follow-up sequence for a preview that has just been sent.
 *
 * The gate is deliberately narrow, and it is a compliance decision rather
 * than a technical one. A cold LinkedIn prospect never gave us an email
 * address or permission to use one, so nothing is queued for them — the
 * operator gets a written follow-up message to send by hand on the channel
 * the conversation is already happening on. Automatic mail is reserved for
 * people who entered our own funnel and handed over an address.
 *
 * Returns whether anything was queued, so the operator is told which of the
 * two situations they are in rather than having to guess.
 */
async function queueCareerFollowUps(
  leadId: string,
  previewId: string,
): Promise<boolean> {
  const supabase = tryGetServiceClient();
  if (!supabase) return false;

  try {
    const { data: lead } = await supabase
      .from("leads")
      .select("email, do_not_contact")
      .eq("id", leadId)
      .maybeSingle<{ email: string | null; do_not_contact: boolean }>();

    const email = lead?.email?.trim() ?? "";
    if (!email || lead?.do_not_contact) return false;

    const [preview, existing] = await Promise.all([
      getLatestPreviewForLead(leadId),
      supabase
        .from("follow_ups")
        .select("kind")
        .eq("lead_id", leadId)
        .then(({ data }) => (data ?? []).map((row) => row.kind as FollowUpKind)),
    ]);

    if (!preview || preview.id !== previewId) return false;

    const orders = await supabase
      .from("orders")
      .select("status, checkout_started_at")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false });

    const rows = orders.data ?? [];
    const hasPaidOrder = rows.some((row) => row.status === "paid");
    const checkoutStartedAt =
      (rows.find((row) => row.checkout_started_at)?.checkout_started_at as
        | string
        | undefined) ?? null;

    const queued = await syncFollowUps({
      leadId,
      analysisId: null,
      state: {
        doNotContact: false,
        reportSentAt: preview.sentAt ?? new Date().toISOString(),
        firstViewedAt: preview.firstViewedAt,
        checkoutStartedAt,
        hasPaidOrder,
        deliveredAt: null,
        deliveredPackageId: null,
        existingKinds: existing,
      },
    });

    return queued > 0;
  } catch (error) {
    console.error("[career] queueCareerFollowUps failed", error);
    return false;
  }
}

/** The operator's own name, for signing outreach. */
function senderName(): string | null {
  const configured = process.env.OUTREACH_SENDER_NAME?.trim();
  if (configured) return configured;
  // Falling back to the local part of ADMIN_EMAIL is better than an unsigned
  // message, but only when it looks like a name rather than "info" or "admin".
  const local = serverEnv.adminEmail.split("@")[0] ?? "";
  const cleaned = local.replace(/[._-]+/g, " ").trim();
  if (!cleaned || /^(admin|info|hello|contact|team|support)$/i.test(cleaned)) {
    return null;
  }
  return cleaned
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/* -------------------------------------------------------------------------- */
/* Profile photograph                                                         */
/* -------------------------------------------------------------------------- */

const PROFILE_IMAGE_BUCKET = "profile-images";
const PROFILE_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const PROFILE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Attaches a real photograph of the prospect to their preview.
 *
 * The showroom's poster card is the strongest recognition device the product
 * has, and it only works with a genuine photograph — which the application
 * has no automated way to obtain. So it comes from here: the operator either
 * uploads a file or pastes a URL a provider legitimately supplied.
 *
 * What this action will not do, at any layer:
 *
 *   - generate a face
 *   - substitute a stock portrait
 *   - scrape an image from a profile page we have no licence to
 *
 * Those are not omissions of convenience. The image sits directly beside the
 * person's real name on a page asking them for money, which makes it the
 * single worst position in the product for a fabrication, and a plausible
 * wrong face is far more damaging than a monogram.
 *
 * Provenance is recorded alongside the URL so a later reader can tell which
 * of the permitted routes it came through.
 */
export async function setProfileImageAction(
  leadId: string,
  previewId: string,
  formData: FormData,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const supabase = tryGetServiceClient();
  if (!supabase) return failure("Storage is not configured.");

  const pastedUrl = String(formData.get("imageUrl") ?? "").trim();
  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;

  let url: string;
  let source: "uploaded" | "manual_url";

  if (hasFile) {
    if (!PROFILE_IMAGE_MIME.has(file.type)) {
      return failure("Use a JPEG, PNG or WebP image.");
    }
    if (file.size > PROFILE_IMAGE_MAX_BYTES) {
      return failure("That image is larger than 4 MB.");
    }

    const extension =
      file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    // Timestamped rather than overwritten, so a CDN holding the old object
    // cannot serve a stale face on a link the operator has already sent.
    const path = `${previewId}/${Date.now()}.${extension}`;

    const { error } = await supabase.storage
      .from(PROFILE_IMAGE_BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });

    if (error) {
      console.error("[career] profile image upload failed", error);
      return failure("Could not upload that image.");
    }

    url = supabase.storage.from(PROFILE_IMAGE_BUCKET).getPublicUrl(path).data
      .publicUrl;
    source = "uploaded";
  } else {
    if (!pastedUrl) return failure("Choose a file or paste an image URL.");

    // Parsed rather than pattern-matched: the value ends up in an <img src>
    // on a page we send to a stranger, so a scheme we did not intend must not
    // survive this check.
    let parsed: URL;
    try {
      parsed = new URL(pastedUrl);
    } catch {
      return failure("That is not a valid URL.");
    }
    if (parsed.protocol !== "https:") {
      return failure("The image URL must be https.");
    }

    url = parsed.toString();
    source = "manual_url";
  }

  const applied = await patchPreviewIdentity(previewId, {
    profileImageUrl: url,
    profileImageSource: { source, verified: true },
  });
  if (!applied) return failure("Could not save it to the preview.");

  revalidatePath(`/admin/leads/${leadId}`);
  return { ok: true, message: "Photograph attached to the preview." };
}

/** Removes the photograph. The showroom falls back to the monogram poster. */
export async function removeProfileImageAction(
  leadId: string,
  previewId: string,
): Promise<CareerActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const applied = await patchPreviewIdentity(previewId, {
    profileImageUrl: null,
    profileImageSource: null,
  });
  if (!applied) return failure("Could not update the preview.");

  revalidatePath(`/admin/leads/${leadId}`);
  return { ok: true, message: "Photograph removed." };
}

/**
 * Merges a patch into the stored profile's identity block.
 *
 * Read-modify-write on the JSON column rather than a dedicated column,
 * because the profile is the canonical record and splitting one of its fields
 * out would give the showroom two places to look for the same fact.
 */
async function patchPreviewIdentity(
  previewId: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  const supabase = tryGetServiceClient();
  if (!supabase) return false;

  try {
    const { data, error } = await supabase
      .from("career_previews")
      .select("profile")
      .eq("id", previewId)
      .maybeSingle<{ profile: Record<string, unknown> | null }>();

    if (error || !data?.profile) return false;

    const profile = data.profile;
    const identity = (profile.identity ?? {}) as Record<string, unknown>;

    const { error: writeError } = await supabase
      .from("career_previews")
      .update({ profile: { ...profile, identity: { ...identity, ...patch } } })
      .eq("id", previewId);

    return !writeError;
  } catch (error) {
    console.error("[career] patchPreviewIdentity failed", error);
    return false;
  }
}
