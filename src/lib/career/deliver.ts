import "server-only";

import { sendPreviewEmail } from "../email/send";
import { getLeadContact, updateLead } from "../crm/repository";

import { buildPreviewEmail } from "./previewEmail";
import { previewUrlFor } from "./previewUrl";
import { greetingName } from "./profile";
import {
  getPreviewById,
  markPreviewSent,
  recordCareerEvent,
  type CareerPreviewRecord,
} from "./repository";

/**
 * The one place a preview is emailed to the person it describes.
 *
 * Generating a preview and sending it are separate acts, and this is the
 * second one. Keeping it in its own module — rather than inlining a
 * `sendPreviewEmail` call at the end of the pipeline — exists so that every
 * refusal below is applied to every send, including sends written later by
 * someone who has not read the pipeline.
 *
 * ## Every reason not to send
 *
 * The message goes to a working professional who did not ask for it, about
 * their own career. There is no version of "sent it twice" or "sent the wrong
 * one" that is recoverable, so the guards are conservative and each one fails
 * closed:
 *
 *   - **consent** — `do_not_contact` ends it, and an unreadable flag counts as
 *     do-not-contact rather than as permission;
 *   - **an address** — no email, no send, and nothing is inferred from a
 *     LinkedIn slug;
 *   - **the quality gate** — a preview that is not `ready` was held for review,
 *     which is precisely the state in which it must not be mailed. This is the
 *     guard the whole grounding pipeline exists to feed;
 *   - **idempotency** — `sent_at` means it has already gone. Regenerating a
 *     preview, replaying a batch or double-clicking the button must not mail
 *     somebody twice.
 *
 * `force` overrides only the last of those. There is deliberately no override
 * for consent, for a missing address, or for the quality gate.
 */

export type DeliveryOutcome =
  | "sent"
  | "already_sent"
  | "do_not_contact"
  | "no_email"
  | "not_ready"
  | "not_found"
  | "incomplete"
  | "email_not_configured"
  | "send_failed";

export interface DeliveryResult {
  outcome: DeliveryOutcome;
  /** True only when a message actually reached the provider. */
  sent: boolean;
  /** Human-readable, for the operator and the batch report. */
  detail: string;
  recipient: string | null;
  previewUrl: string | null;
}

export interface DeliverPreviewInput {
  previewId: string;
  /** Resend even though `sent_at` is set. Never overrides the other guards. */
  force?: boolean;
  /** The sender's own first name, signed at the end when configured. */
  senderName?: string | null;
}

export async function deliverPreview(
  input: DeliverPreviewInput,
): Promise<DeliveryResult> {
  const refuse = (
    outcome: DeliveryOutcome,
    detail: string,
    preview?: CareerPreviewRecord | null,
  ): DeliveryResult => ({
    outcome,
    sent: false,
    detail,
    recipient: null,
    previewUrl: preview ? previewUrlFor(preview) : null,
  });

  const preview = await getPreviewById(input.previewId);
  if (!preview) {
    return refuse("not_found", "No preview with that id.");
  }

  if (preview.revoked || preview.expired) {
    return refuse("not_ready", "This preview has been revoked or has expired.", preview);
  }

  if (preview.status !== "ready") {
    return refuse(
      "not_ready",
      preview.status === "needs_review"
        ? "Held for review — the quality gate flagged something. Not sent."
        : `Preview status is "${preview.status}". Not sent.`,
      preview,
    );
  }

  if (!preview.profile || !preview.analysis) {
    return refuse("incomplete", "The preview has no stored profile to write from.", preview);
  }

  if (preview.sentAt && !input.force) {
    return refuse(
      "already_sent",
      `Already sent on ${preview.sentAt.slice(0, 10)}. Pass force to send again.`,
      preview,
    );
  }

  const contact = await getLeadContact(preview.leadId);
  if (!contact) {
    return refuse("not_found", "The lead behind this preview could not be read.", preview);
  }

  if (contact.doNotContact) {
    return refuse("do_not_contact", "This lead is marked do-not-contact.", preview);
  }

  const recipient = contact.email?.trim();
  if (!recipient) {
    return refuse("no_email", "No email address on file for this lead.", preview);
  }

  const previewUrl = previewUrlFor(preview);

  /*
   * The greeting name, not the lead's stored name.
   *
   * `greetingName` returns null when the name was derived rather than read —
   * from a LinkedIn slug, say — and the email falls back to "Hello". Opening a
   * cold message with a guessed first name is worse than opening without one,
   * because getting somebody's name wrong is the one mistake that proves
   * nobody looked.
   */
  const email = buildPreviewEmail({
    firstName: greetingName(preview.profile),
    profile: preview.profile,
    analysis: preview.analysis,
    previewUrl,
    locale: contact.locale,
    senderName: input.senderName ?? null,
  });

  const result = await sendPreviewEmail({
    to: recipient,
    email,
    leadId: preview.leadId,
  });

  if (!result.sent) {
    return {
      outcome:
        result.reason === "email_not_configured"
          ? "email_not_configured"
          : "send_failed",
      sent: false,
      detail:
        result.reason === "email_not_configured"
          ? "RESEND_API_KEY is not configured, so nothing was sent."
          : `The provider rejected it: ${result.reason ?? "unknown error"}.`,
      recipient,
      previewUrl,
    };
  }

  /*
   * Marked sent only after the provider accepted it.
   *
   * The other order — mark, then send — loses the preview permanently if the
   * send fails, because `sent_at` would then refuse every retry. Marking after
   * means the worst case is a duplicate on a crash between the two, which is
   * recoverable in a way that never-sending is not.
   */
  await markPreviewSent(preview.id);
  await updateLead(preview.leadId, {
    lastContactedAt: new Date().toISOString(),
  });
  await recordCareerEvent({
    previewId: preview.id,
    leadId: preview.leadId,
    type: "preview_sent",
  });

  return {
    outcome: "sent",
    sent: true,
    detail: `Sent to ${recipient}.`,
    recipient,
    previewUrl,
  };
}
