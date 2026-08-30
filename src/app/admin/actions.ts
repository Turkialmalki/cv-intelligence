"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { UPLOAD_LIMITS } from "@/lib/analysis/config";
import { analyzeCV } from "@/lib/analysis/engine";
import { requireAdmin } from "@/lib/admin/guard";
import { getLeadDetail } from "@/lib/admin/detail";
import { reportUrl } from "@/lib/appUrl";
import {
  addDeliverable,
  advanceLeadStatus,
  createLead,
  createOrGetPendingOrder,
  markReportSent,
  recordReportEvent,
  setReportRevoked,
  updateLead,
  updateOrderFulfillment,
} from "@/lib/crm/repository";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/crm/status";
import { sendLifecycleEmail, sendReportEmail } from "@/lib/email/send";
import { LIFECYCLE_TEMPLATES, type LifecycleTemplate } from "@/lib/email/lifecycle";
import {
  cancelFollowUp,
  listDueFollowUps,
  sendFollowUp,
  syncFollowUps,
  templateForKind,
} from "@/lib/followups/repository";
import { getServicePackage } from "@/lib/packages";
import {
  FileTooLargeError,
  UnsupportedFileError,
  conditionMessage,
  parseDocument,
  parsePastedText,
  validateUpload,
} from "@/lib/parsing";
import { reportOverridesSchema } from "@/lib/report/overrides";
import { persistAnalysis } from "@/lib/repository";
import { tryGetServiceClient } from "@/lib/supabase/admin";

/**
 * Admin server actions.
 *
 * Every action starts with `requireAdmin()`, which throws unless the session
 * email matches ADMIN_EMAIL. That is the authorisation boundary for the whole
 * pipeline — the service-role client used below bypasses RLS entirely, so
 * nothing here may run before that check.
 *
 * Actions return a discriminated result rather than throwing at the form,
 * because a thrown server action in production shows the user a generic
 * digest and loses the reason.
 */

export interface ActionResult {
  ok: boolean;
  message?: string;
  /** Set by actions that create something the caller needs to navigate to. */
  id?: string;
  token?: string;
}

function failure(message: string): ActionResult {
  return { ok: false, message };
}

async function guard(): Promise<ActionResult | null> {
  try {
    await requireAdmin();
    return null;
  } catch {
    return failure("Not authorised.");
  }
}

/* -------------------------------------------------------------------------- */
/* Leads                                                                      */
/* -------------------------------------------------------------------------- */

const leadSchema = z.object({
  name: z.string().trim().min(1, "A name is required.").max(120),
  email: z.string().trim().email("A valid email is required.").max(200),
  linkedinUrl: z.string().trim().url().max(400).optional().or(z.literal("")),
  targetRole: z.string().trim().max(160).optional().or(z.literal("")),
  targetCompany: z.string().trim().max(160).optional().or(z.literal("")),
  localePref: z.enum(["en", "ar"]).default("en"),
  adminNotes: z.string().trim().max(4000).optional().or(z.literal("")),
});

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function createLeadAction(
  formData: FormData,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const parsed = leadSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    targetRole: formData.get("targetRole") ?? "",
    targetCompany: formData.get("targetCompany") ?? "",
    localePref: formData.get("localePref") === "ar" ? "ar" : "en",
    adminNotes: formData.get("adminNotes") ?? "",
  });

  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Please check the form.");
  }

  try {
    const leadId = await createLead({
      name: parsed.data.name,
      email: parsed.data.email,
      linkedinUrl: blankToNull(parsed.data.linkedinUrl),
      targetRole: blankToNull(parsed.data.targetRole),
      targetCompany: blankToNull(parsed.data.targetCompany),
      localePref: parsed.data.localePref,
      source: "linkedin",
      adminNotes: blankToNull(parsed.data.adminNotes),
    });

    revalidatePath("/admin");
    return { ok: true, id: leadId };
  } catch (error) {
    console.error("[admin] createLead failed", error);
    return failure("Could not create the lead. Is the database reachable?");
  }
}

export async function updateLeadAction(
  leadId: string,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const parsed = leadSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    targetRole: formData.get("targetRole") ?? "",
    targetCompany: formData.get("targetCompany") ?? "",
    localePref: formData.get("localePref") === "ar" ? "ar" : "en",
    adminNotes: formData.get("adminNotes") ?? "",
  });

  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Please check the form.");
  }

  try {
    await updateLead(leadId, {
      name: parsed.data.name,
      email: parsed.data.email,
      linkedinUrl: blankToNull(parsed.data.linkedinUrl),
      targetRole: blankToNull(parsed.data.targetRole),
      targetCompany: blankToNull(parsed.data.targetCompany),
      localePref: parsed.data.localePref,
      adminNotes: blankToNull(parsed.data.adminNotes),
    });
    revalidatePath(`/admin/leads/${leadId}`);
    return { ok: true };
  } catch (error) {
    console.error("[admin] updateLead failed", error);
    return failure("Could not save those changes.");
  }
}

export async function setLeadStatusAction(
  leadId: string,
  status: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  if (!(LEAD_STATUSES as readonly string[]).includes(status)) {
    return failure("Unknown status.");
  }

  try {
    // An explicit admin change is authoritative and may move a lead
    // backwards — unlike the automatic progression, which never does.
    await updateLead(leadId, { status: status as LeadStatus });
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    console.error("[admin] setLeadStatus failed", error);
    return failure("Could not change the status.");
  }
}

export async function setDoNotContactAction(
  leadId: string,
  doNotContact: boolean,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await updateLead(leadId, { doNotContact });

    // Opting out must take effect immediately, including for anything
    // already queued — a nudge sent after someone asked to stop is the one
    // failure mode this feature cannot have.
    if (doNotContact) {
      const supabase = tryGetServiceClient();
      if (supabase) {
        await supabase
          .from("follow_ups")
          .update({
            status: "cancelled",
            cancelled_reason: "lead marked do-not-contact",
          })
          .eq("lead_id", leadId)
          .eq("status", "pending");
      }
    }

    revalidatePath(`/admin/leads/${leadId}`);
    return { ok: true };
  } catch (error) {
    console.error("[admin] setDoNotContact failed", error);
    return failure("Could not update the contact preference.");
  }
}

/* -------------------------------------------------------------------------- */
/* Analysis                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Parses an uploaded CV and stores the analysis against an existing lead.
 *
 * This is the admin-originated path: the lead already exists because the
 * conversation started on LinkedIn, and the CV arrives afterwards. The
 * deterministic engine is the same one the public form uses — there is only
 * one scoring path in the product.
 */
export async function analyzeForLeadAction(
  leadId: string,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const lead = await getLeadDetail(leadId);
  if (!lead) return failure("Lead not found.");

  const file = formData.get("file");
  const pasted = String(formData.get("pastedText") ?? "").trim();
  const jobDescription = String(formData.get("jobDescription") ?? "").trim();
  const targetRole =
    String(formData.get("targetRole") ?? "").trim() || lead.targetRole || null;

  const hasFile = file instanceof File && file.size > 0;
  if (!hasFile && pasted.length === 0) {
    return failure("Upload a CV file or paste the CV text.");
  }

  await advanceLeadStatus(leadId, "analyzing");

  let parsed;
  let filename = "pasted-text.txt";
  let mimeType = "text/plain";
  let fileSize = pasted.length;

  try {
    if (hasFile) {
      validateUpload({ size: file.size, name: file.name, type: file.type });
      filename = file.name;
      mimeType = file.type || "application/octet-stream";
      fileSize = file.size;
      const buffer = Buffer.from(await file.arrayBuffer());
      parsed = await parseDocument(buffer, file.name, mimeType);
    } else {
      parsed = parsePastedText(pasted);
    }
  } catch (error) {
    if (error instanceof FileTooLargeError) return failure(error.message);
    if (error instanceof UnsupportedFileError) return failure(error.message);
    console.error("[admin] parsing failed", error);
    return failure(
      `Could not read that file. Accepted formats: ${UPLOAD_LIMITS.allowedExtensions.join(", ")}.`,
    );
  }

  if (
    parsed.condition === "image_based_document" ||
    parsed.condition === "unreadable"
  ) {
    return failure(
      conditionMessage(parsed.condition) ??
        "That file has no readable text — it is probably a scan or an image-only PDF. Ask the candidate for the original document.",
    );
  }

  try {
    const result = analyzeCV({
      text: parsed.text,
      parserPageCount: parsed.pageCount,
      condition: parsed.condition,
      jobDescription: jobDescription || null,
      targetRole,
    });

    const persisted = await persistAnalysis({
      leadId,
      lead: {
        name: lead.name,
        email: lead.email,
        targetRole,
        source: lead.source,
      },
      document: {
        filename,
        mimeType,
        fileSize,
        language: parsed.language,
        extractedText: parsed.text,
        storagePath: null,
      },
      analysis: { jobDescription: jobDescription || null, targetRole },
      result,
    });

    if (!persisted.persisted) {
      return failure("The analysis ran but could not be saved.");
    }

    if (targetRole && targetRole !== lead.targetRole) {
      await updateLead(leadId, { targetRole });
    }

    if (persisted.analysisId) {
      await recordReportEvent({
        analysisId: persisted.analysisId,
        leadId,
        type: "report_created",
        sessionId: null,
      });
    }

    await advanceLeadStatus(leadId, "report_ready");

    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin");

    return {
      ok: true,
      token: persisted.token,
      message: conditionMessage(parsed.condition) ?? undefined,
    };
  } catch (error) {
    console.error("[admin] analyze failed", error);
    return failure("The analysis failed. The file may be malformed.");
  }
}

export async function saveOverridesAction(
  leadId: string,
  analysisId: string,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const raw = {
    headline: String(formData.get("headline") ?? "").trim() || undefined,
    recommendation:
      String(formData.get("recommendation") ?? "").trim() || undefined,
    recommendedPackageId:
      String(formData.get("recommendedPackageId") ?? "").trim() || undefined,
    overallScore: formData.get("overallScore")
      ? Number(formData.get("overallScore"))
      : undefined,
    scoreNote: String(formData.get("scoreNote") ?? "").trim() || undefined,
    hiddenFindingIds: formData
      .getAll("hiddenFindingIds")
      .map((value) => String(value))
      .filter(Boolean),
    internalNote: String(formData.get("internalNote") ?? "").trim() || undefined,
  };

  // An adjusted score without a stated reason is exactly the kind of quiet
  // edit that makes a report untrustworthy later.
  if (raw.overallScore !== undefined && !raw.scoreNote) {
    return failure("Adjusting the score requires a short justification.");
  }

  const parsed = reportOverridesSchema.safeParse({
    ...raw,
    hiddenFindingIds:
      raw.hiddenFindingIds.length > 0 ? raw.hiddenFindingIds : undefined,
  });

  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Invalid edit.");
  }

  const supabase = tryGetServiceClient();
  if (!supabase) return failure("Database unavailable.");

  const { error } = await supabase
    .from("analyses")
    .update({ admin_overrides: parsed.data })
    .eq("id", analysisId);

  if (error) {
    console.error("[admin] saveOverrides failed", error);
    return failure("Could not save those edits.");
  }

  revalidatePath(`/admin/leads/${leadId}`);
  return { ok: true };
}

export async function setReportRevokedAction(
  leadId: string,
  analysisId: string,
  revoked: boolean,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    await setReportRevoked(analysisId, revoked);
    revalidatePath(`/admin/leads/${leadId}`);
    return { ok: true };
  } catch (error) {
    console.error("[admin] setReportRevoked failed", error);
    return failure("Could not change the link's status.");
  }
}

/* -------------------------------------------------------------------------- */
/* Sending                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Sends the report to the candidate and queues the follow-up sequence.
 *
 * Queuing happens here rather than at analysis time because "sent" is the
 * event the sequence is timed from — chasing someone about a report they
 * were never sent would be incoherent.
 */
export async function sendReportAction(leadId: string): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const lead = await getLeadDetail(leadId);
  if (!lead) return failure("Lead not found.");
  if (!lead.analysis) return failure("This lead has no report yet.");
  if (lead.doNotContact) {
    return failure("This lead is marked do-not-contact.");
  }

  const sent = await sendReportEmail({
    to: lead.email,
    name: lead.name,
    token: lead.analysis.token,
    result: lead.analysis.result,
    locale: lead.localePref,
    analysisId: lead.analysis.id,
  });

  if (!sent.sent) {
    return failure(
      sent.reason === "email_not_configured"
        ? "Email is not configured (RESEND_API_KEY). The report link still works and can be sent manually."
        : "The email could not be sent. The report link still works.",
    );
  }

  await markReportSent(lead.analysis.id);
  await recordReportEvent({
    analysisId: lead.analysis.id,
    leadId,
    type: "report_sent",
    sessionId: null,
  });
  await advanceLeadStatus(leadId, "report_sent");
  await updateLead(leadId, { lastContactedAt: new Date().toISOString() });

  await syncFollowUps({
    leadId,
    analysisId: lead.analysis.id,
    state: {
      doNotContact: false,
      reportSentAt: new Date().toISOString(),
      firstViewedAt: lead.analysis.firstViewedAt,
      checkoutStartedAt: null,
      hasPaidOrder: lead.orders.some((order) => order.status === "paid"),
      deliveredAt: null,
      deliveredPackageId: null,
      existingKinds: lead.followUps.map((followUp) => followUp.kind),
    },
  });

  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
  return { ok: true, message: `Report sent to ${lead.email}.` };
}

/** Sends one lifecycle email immediately, outside the queue. */
export async function sendManualEmailAction(
  leadId: string,
  template: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  if (!(LIFECYCLE_TEMPLATES as readonly string[]).includes(template)) {
    return failure("Unknown message.");
  }

  const lead = await getLeadDetail(leadId);
  if (!lead) return failure("Lead not found.");
  if (lead.doNotContact) return failure("This lead is marked do-not-contact.");
  if (!lead.analysis) return failure("This lead has no report to link to.");

  const topFinding = lead.analysis.result.findings.find(
    (finding) => finding.severity !== "positive" && finding.addressable,
  );

  const paidOrder = lead.orders.find((order) => order.status === "paid");
  const servicePackage = paidOrder
    ? await getServicePackage(paidOrder.packageId)
    : null;

  const sent = await sendLifecycleEmail({
    to: lead.email,
    name: lead.name,
    locale: lead.localePref,
    template: template as LifecycleTemplate,
    url: reportUrl(lead.analysis.token),
    analysisId: lead.analysis.id,
    topFindingTitle: topFinding?.title ?? null,
    packageName: servicePackage?.name ?? null,
  });

  if (!sent.sent) {
    return failure(
      sent.reason === "email_not_configured"
        ? "Email is not configured (RESEND_API_KEY)."
        : "That message could not be sent.",
    );
  }

  await updateLead(leadId, { lastContactedAt: new Date().toISOString() });
  revalidatePath(`/admin/leads/${leadId}`);
  return { ok: true, message: `Sent to ${lead.email}.` };
}

/* -------------------------------------------------------------------------- */
/* Follow-ups                                                                 */
/* -------------------------------------------------------------------------- */

export async function sendDueFollowUpAction(
  followUpId: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const due = await listDueFollowUps(200);
  const followUp = due.find((candidate) => candidate.id === followUpId);
  if (!followUp) return failure("That follow-up is no longer due.");

  const lead = await getLeadDetail(followUp.leadId);
  const topFinding = lead?.analysis?.result.findings.find(
    (finding) => finding.severity !== "positive" && finding.addressable,
  );

  const result = await sendFollowUp({
    followUp,
    topFindingTitle: topFinding?.title ?? null,
  });

  revalidatePath("/admin");
  revalidatePath(`/admin/leads/${followUp.leadId}`);

  if (!result.sent) {
    return failure(
      result.reason === "do_not_contact"
        ? "That lead has opted out; the follow-up was cancelled."
        : "The follow-up could not be sent.",
    );
  }

  return {
    ok: true,
    message: `${templateForKind(followUp.kind)} sent to ${followUp.leadEmail}.`,
  };
}

export async function cancelFollowUpAction(
  leadId: string,
  followUpId: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  await cancelFollowUp(followUpId, "cancelled by admin");
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Orders and fulfilment                                                      */
/* -------------------------------------------------------------------------- */

const FULFILLMENT = [
  "not_started",
  "in_progress",
  "ready",
  "delivered",
] as const;

export async function setFulfillmentAction(
  leadId: string,
  orderId: string,
  fulfillmentStatus: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  if (!(FULFILLMENT as readonly string[]).includes(fulfillmentStatus)) {
    return failure("Unknown fulfilment status.");
  }

  try {
    await updateOrderFulfillment({
      orderId,
      fulfillmentStatus:
        fulfillmentStatus as (typeof FULFILLMENT)[number],
    });

    // The pipeline stage follows fulfilment, so the board reflects reality
    // without the admin having to update two things.
    if (fulfillmentStatus === "in_progress") {
      await advanceLeadStatus(leadId, "in_progress");
    } else if (fulfillmentStatus === "ready") {
      await advanceLeadStatus(leadId, "ready");
    } else if (fulfillmentStatus === "delivered") {
      await advanceLeadStatus(leadId, "delivered");
      await queueUpsellAfterDelivery(leadId, orderId);
    }

    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    console.error("[admin] setFulfillment failed", error);
    return failure("Could not update fulfilment.");
  }
}

async function queueUpsellAfterDelivery(
  leadId: string,
  orderId: string,
): Promise<void> {
  const lead = await getLeadDetail(leadId);
  if (!lead || lead.doNotContact) return;

  const order = lead.orders.find((candidate) => candidate.id === orderId);
  if (!order) return;

  await syncFollowUps({
    leadId,
    analysisId: lead.analysis?.id ?? null,
    state: {
      doNotContact: false,
      reportSentAt: lead.analysis?.sentAt ?? null,
      firstViewedAt: lead.analysis?.firstViewedAt ?? null,
      checkoutStartedAt: null,
      hasPaidOrder: true,
      deliveredAt: order.deliveredAt ?? new Date().toISOString(),
      deliveredPackageId: order.packageId,
      existingKinds: lead.followUps.map((followUp) => followUp.kind),
    },
  });
}

const deliverableSchema = z.object({
  label: z.string().trim().min(1, "Give the file a name.").max(160),
  externalUrl: z.string().trim().url("That is not a valid URL.").max(600),
});

/**
 * Records a delivered file.
 *
 * Accepts a link rather than an upload for now: the private `deliverables`
 * bucket exists and is wired for signed access, but a link covers the common
 * case (a shared Drive folder, a Docs link the candidate can comment on)
 * without pretending the upload path is finished when it is not.
 */
export async function addDeliverableAction(
  leadId: string,
  orderId: string,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const parsed = deliverableSchema.safeParse({
    label: formData.get("label") ?? "",
    externalUrl: formData.get("externalUrl") ?? "",
  });

  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Check the details.");
  }

  try {
    await addDeliverable({
      orderId,
      label: parsed.data.label,
      storagePath: null,
      externalUrl: parsed.data.externalUrl,
    });
    revalidatePath(`/admin/leads/${leadId}`);
    return { ok: true };
  } catch (error) {
    console.error("[admin] addDeliverable failed", error);
    return failure("Could not record that deliverable.");
  }
}

/**
 * Marks an order paid by hand.
 *
 * Needed because the launch configuration is a hosted payment link, where
 * confirmation arrives out of band. The order is settled with provider
 * "manual" so the record shows plainly that a person asserted this, rather
 * than a verified webhook.
 */
export async function markOrderPaidAction(
  leadId: string,
  orderId: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const supabase = tryGetServiceClient();
  if (!supabase) return failure("Database unavailable.");

  const { error } = await supabase
    .from("orders")
    .update({
      status: "paid",
      provider: "manual",
      paid_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("status", "pending");

  if (error) {
    console.error("[admin] markOrderPaid failed", error);
    return failure("Could not mark that order paid.");
  }

  await advanceLeadStatus(leadId, "paid");
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Creates an order for a lead who agreed to a package over LinkedIn rather
 * than through the report's checkout.
 */
export async function createOrderAction(
  leadId: string,
  packageId: string,
): Promise<ActionResult> {
  const denied = await guard();
  if (denied) return denied;

  const servicePackage = await getServicePackage(packageId);
  if (!servicePackage) return failure("Unknown package.");

  const lead = await getLeadDetail(leadId);
  if (!lead) return failure("Lead not found.");

  const order = await createOrGetPendingOrder({
    leadId,
    analysisId: lead.analysis?.id ?? null,
    packageId: servicePackage.id,
    amount: servicePackage.price ?? 0,
    currency: servicePackage.currency,
    provider: "manual",
  });

  if (!order) return failure("Could not create that order.");

  revalidatePath(`/admin/leads/${leadId}`);
  return { ok: true, id: order.id };
}
