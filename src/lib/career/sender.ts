import { serverEnv } from "../env";

/**
 * The operator's own name, for signing outreach.
 *
 * Extracted from the admin action because the batch onboarding script needs
 * the same answer, and briefly had its own — reading a differently-named
 * environment variable, so a name configured for one path silently did not
 * apply to the other. Two definitions of "who is this email from" is the kind
 * of split that shows up as an unsigned message to a stranger.
 *
 * Falling back to the local part of `ADMIN_EMAIL` is better than an unsigned
 * message, but only when it looks like a person. "info", "admin" and "support"
 * are roles, and signing a personal note "— Support" is worse than not signing
 * it at all.
 */
export function outreachSenderName(): string | null {
  const configured = process.env.OUTREACH_SENDER_NAME?.trim();
  if (configured) return configured;

  const local = serverEnv.adminEmail.split("@")[0] ?? "";
  const cleaned = local.replace(/[._-]+/g, " ").trim();
  if (!cleaned || /^(admin|info|hello|contact|team|support|no-?reply)$/i.test(cleaned)) {
    return null;
  }

  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
