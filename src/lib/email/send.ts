import "server-only";

import { Resend } from "resend";

import type { AnalysisResult } from "../analysis/schema";
import { reportUrl } from "../appUrl";
import { isEmailConfigured, serverEnv } from "../env";
import { recordEmailEvent } from "../repository";
import { buildLifecycleEmail, type LifecycleTemplate } from "./lifecycle";
import type { RenderedEmail } from "./shell";
import { buildReportEmail } from "./template";

/**
 * Transactional email.
 *
 * Sending must never fail an analysis. The user's report already exists and
 * is already reachable by the time we get here, so every failure path logs to
 * email_events and returns — it never throws into the request.
 */

let client: Resend | null = null;

function getClient(): Resend | null {
  if (!isEmailConfigured()) return null;
  if (!client) client = new Resend(serverEnv.resendApiKey);
  return client;
}

export interface SendReportEmailInput {
  to: string;
  name: string;
  token: string;
  result: AnalysisResult;
  locale: "en" | "ar";
  analysisId: string | null;
  eventType?: string;
}

export interface SendResult {
  sent: boolean;
  messageId: string | null;
  reason?: string;
}

export async function sendReportEmail(
  input: SendReportEmailInput,
): Promise<SendResult> {
  const eventType = input.eventType ?? "report_ready";
  const resend = getClient();

  if (!resend) {
    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType,
      status: "skipped",
      errorMessage: "RESEND_API_KEY not configured",
    });
    return { sent: false, messageId: null, reason: "email_not_configured" };
  }

  const url = reportUrl(input.token);
  const { subject, html, text } = buildReportEmail({
    name: input.name,
    result: input.result,
    reportUrl: url,
    locale: input.locale,
  });

  try {
    const { data, error } = await resend.emails.send({
      from: serverEnv.resendFromEmail,
      to: input.to,
      subject,
      html,
      text,
    });

    if (error) {
      await recordEmailEvent({
        analysisId: input.analysisId,
        recipient: input.to,
        eventType,
        status: "failed",
        errorMessage: error.message ?? "unknown Resend error",
      });
      console.error("[email] send failed", error);
      return { sent: false, messageId: null, reason: error.message };
    }

    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType,
      status: "sent",
      providerMessageId: data?.id ?? null,
    });

    return { sent: true, messageId: data?.id ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType,
      status: "failed",
      errorMessage: message,
    });
    console.error("[email] send threw", error);
    return { sent: false, messageId: null, reason: message };
  }
}

export interface SendLifecycleEmailInput {
  to: string;
  name: string;
  locale: "en" | "ar";
  template: LifecycleTemplate;
  url: string;
  analysisId: string | null;
  topFindingTitle?: string | null;
  packageName?: string | null;
}

/**
 * Sends one lifecycle email.
 *
 * Same contract as the report email: never throws, always records what
 * happened to `email_events`, and returns a result the caller can act on.
 * The event type recorded is the template name, so the admin timeline shows
 * exactly which message a lead received.
 */
export async function sendLifecycleEmail(
  input: SendLifecycleEmailInput,
): Promise<SendResult> {
  const resend = getClient();

  if (!resend) {
    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType: input.template,
      status: "skipped",
      errorMessage: "RESEND_API_KEY not configured",
    });
    return { sent: false, messageId: null, reason: "email_not_configured" };
  }

  const { subject, html, text } = buildLifecycleEmail({
    template: input.template,
    name: input.name,
    locale: input.locale,
    url: input.url,
    topFindingTitle: input.topFindingTitle ?? null,
    packageName: input.packageName ?? null,
  });

  try {
    const { data, error } = await resend.emails.send({
      from: serverEnv.resendFromEmail,
      to: input.to,
      subject,
      html,
      text,
    });

    if (error) {
      await recordEmailEvent({
        analysisId: input.analysisId,
        recipient: input.to,
        eventType: input.template,
        status: "failed",
        errorMessage: error.message ?? "unknown Resend error",
      });
      console.error("[email] lifecycle send failed", error);
      return { sent: false, messageId: null, reason: error.message };
    }

    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType: input.template,
      status: "sent",
      providerMessageId: data?.id ?? null,
    });

    return { sent: true, messageId: data?.id ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    await recordEmailEvent({
      analysisId: input.analysisId,
      recipient: input.to,
      eventType: input.template,
      status: "failed",
      errorMessage: message,
    });
    console.error("[email] lifecycle send threw", error);
    return { sent: false, messageId: null, reason: message };
  }
}

/* -------------------------------------------------------------------------- */
/* Career preview                                                             */
/* -------------------------------------------------------------------------- */

export interface SendPreviewEmailInput {
  to: string;
  /** Rendered upstream, because building it needs the profile and analysis. */
  email: RenderedEmail;
  /** Recorded against the lead so the admin timeline shows the send. */
  leadId: string;
}

/**
 * Sends a generated preview to the person it describes.
 *
 * Same contract as everything else here: never throws, always records what
 * happened, returns a result the caller acts on. The decision about *whether*
 * this person should be emailed at all — consent, a real address, a preview
 * that passed its quality gate, and whether one was already sent — is not made
 * here. It is made in `career/deliver.ts`, so that no future caller can reach
 * the provider by going around it.
 *
 * `analysisId` is null: a career preview is not a report analysis, and the
 * recipient plus event type are what the timeline is read by.
 */
export async function sendPreviewEmail(
  input: SendPreviewEmailInput,
): Promise<SendResult> {
  const eventType = "career_preview_sent";
  const resend = getClient();

  if (!resend) {
    await recordEmailEvent({
      analysisId: null,
      recipient: input.to,
      eventType,
      status: "skipped",
      errorMessage: "RESEND_API_KEY not configured",
    });
    return { sent: false, messageId: null, reason: "email_not_configured" };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: serverEnv.resendFromEmail,
      to: input.to,
      subject: input.email.subject,
      html: input.email.html,
      text: input.email.text,
    });

    if (error) {
      await recordEmailEvent({
        analysisId: null,
        recipient: input.to,
        eventType,
        status: "failed",
        errorMessage: error.message ?? "unknown Resend error",
      });
      console.error("[email] preview send failed", error);
      return { sent: false, messageId: null, reason: error.message };
    }

    await recordEmailEvent({
      analysisId: null,
      recipient: input.to,
      eventType,
      status: "sent",
      providerMessageId: data?.id ?? null,
    });

    return { sent: true, messageId: data?.id ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    await recordEmailEvent({
      analysisId: null,
      recipient: input.to,
      eventType,
      status: "failed",
      errorMessage: message,
    });
    console.error("[email] preview send threw", error);
    return { sent: false, messageId: null, reason: message };
  }
}
