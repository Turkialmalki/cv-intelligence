import "server-only";

import { tryGetServiceClient } from "../../supabase/admin";
import { buildCareerProfile } from "../normalize";

import {
  cvProfileProvider,
  isUsableProfile,
  linkedInApprovedProvider,
  manualProfileProvider,
  thirdPartyProfileProvider,
} from "./providers";
import {
  resolved,
  unresolved,
  type CareerProfileSource,
  type CareerProfileSourceResult,
  type ProfileSourceInput,
} from "./types";

export * from "./types";
export {
  cvProfileProvider,
  identityFromUrl,
  isUsableProfile,
  linkedInApprovedProvider,
  manualProfileProvider,
  thirdPartyProfileProvider,
} from "./providers";
export { cleanLinkedInPaste, looksLikeLinkedInPaste } from "./linkedinPaste";

/* -------------------------------------------------------------------------- */
/* ExistingCustomerProvider                                                   */
/* -------------------------------------------------------------------------- */

/**
 * A CV this lead already gave us.
 *
 * Someone who bought a report last month and is being approached about
 * LinkedIn optimisation should not be asked for their CV again. This is the
 * cheapest possible acquisition — the data is already ours and already
 * consented to.
 */
export const existingCustomerProvider: CareerProfileSource = {
  id: "existing_customer",
  label: "Existing customer data",

  available(input) {
    return Boolean(input.leadId);
  },

  async resolve(input): Promise<CareerProfileSourceResult> {
    const supabase = tryGetServiceClient();
    if (!supabase || !input.leadId) {
      return unresolved("existing_customer", "existing_customer");
    }

    try {
      const { data, error } = await supabase
        .from("cv_documents")
        .select("extracted_text")
        .eq("lead_id", input.leadId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<{ extracted_text: string }>();

      if (error || !data?.extracted_text || data.extracted_text.length < 200) {
        return unresolved("existing_customer", "existing_customer");
      }

      const profile = buildCareerProfile({
        text: data.extracted_text,
        source: "existing_customer",
        known: input.known,
      });

      if (!isUsableProfile(profile)) {
        return unresolved("existing_customer", "existing_customer");
      }

      return resolved(
        "existing_customer",
        "existing_customer",
        profile,
        "From the CV already on file",
      );
    } catch (error) {
      console.error("[career] existing customer lookup failed", error);
      return unresolved("existing_customer", "existing_customer");
    }
  },
};

/* -------------------------------------------------------------------------- */
/* The chain                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Adapters in priority order.
 *
 * Pasted text and an uploaded CV come before the stored document because a
 * source the operator supplied *for this preview* is by definition the most
 * current. The approved-LinkedIn adapter sits first so that the day a
 * partner capability becomes available, enabling it is a configuration change
 * rather than a code change.
 */
export const PROFILE_SOURCES: readonly CareerProfileSource[] = [
  linkedInApprovedProvider,
  thirdPartyProfileProvider,
  manualProfileProvider,
  cvProfileProvider,
  existingCustomerProvider,
];

export interface ResolveOutcome extends CareerProfileSourceResult {
  /** Every adapter tried, for the operator's benefit when nothing worked. */
  attempted: Array<{ id: string; label: string; detail: string | null }>;
}

/**
 * Runs the chain and returns the first adapter that produced a usable
 * profile.
 *
 * An adapter that is unavailable is skipped silently; one that ran and failed
 * contributes its reason to `attempted`, so the admin view can explain what
 * happened instead of showing a bare failure.
 */
export async function resolveCareerProfile(
  input: ProfileSourceInput,
): Promise<ResolveOutcome> {
  const attempted: ResolveOutcome["attempted"] = [];
  let lastFallback: CareerProfileSourceResult["fallback"] = null;

  for (const source of PROFILE_SOURCES) {
    if (!source.available(input)) continue;

    const result = await source.resolve(input);
    attempted.push({
      id: source.id,
      label: source.label,
      detail: result.detail ?? result.fallback?.title ?? null,
    });

    if (result.ok && result.profile) {
      return { ...result, attempted };
    }
    if (result.fallback) lastFallback = result.fallback;
  }

  return {
    ...unresolved(
      "none",
      "manual",
      lastFallback ?? {
        kind: "paste_profile",
        title: "Paste the profile to continue",
        detail:
          "Open the LinkedIn profile, select all, copy, and paste it in. " +
          "Everything after that is automatic.",
      },
    ),
    attempted,
  };
}
