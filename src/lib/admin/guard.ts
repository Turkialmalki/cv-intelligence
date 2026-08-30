import "server-only";

import { serverEnv } from "../env";
import { getSessionEmail } from "../supabase/server";

/**
 * The authorisation boundary for every admin operation.
 *
 * Authentication alone is not authorisation: anyone can create a Supabase
 * user against a public project, so a valid session proves only that someone
 * signed in. The email check against ADMIN_EMAIL is what actually protects
 * the pipeline, and it runs on the server before any service-role query.
 *
 * Every server action starts with a call to this. It throws rather than
 * returning a flag so a forgotten check cannot silently pass.
 */
export async function requireAdmin(): Promise<string> {
  const adminEmail = serverEnv.adminEmail;
  if (!adminEmail) {
    throw new Error("No ADMIN_EMAIL is configured for this deployment.");
  }

  const sessionEmail = await getSessionEmail();
  if (!sessionEmail || sessionEmail !== adminEmail) {
    throw new Error("Not authorised.");
  }

  return sessionEmail;
}

/** Non-throwing variant, for rendering decisions rather than authorisation. */
export async function isAdmin(): Promise<boolean> {
  try {
    await requireAdmin();
    return true;
  } catch {
    return false;
  }
}
