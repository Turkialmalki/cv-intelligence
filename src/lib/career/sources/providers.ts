import { buildCareerProfile } from "../normalize";
import { displayNameFromSlug, parseLinkedInProfile } from "../linkedin";
import type { CareerProfile } from "../profile";

import {
  cleanLinkedInPaste,
  extractPastedHeadline,
  looksLikeLinkedInPaste,
} from "./linkedinPaste";
import {
  resolved,
  unresolved,
  type CareerProfileSource,
  type CareerProfileSourceResult,
} from "./types";

/**
 * The acquisition adapters, in the order the resolver tries them.
 *
 * The ordering encodes the compliance position, not a technical preference:
 *
 *   1. An approved LinkedIn capability, where one applies.
 *   2. A configured third-party provider, only if the operator has one whose
 *      terms permit this use and has said so explicitly.
 *   3. Data the person handed over themselves — a pasted profile or a CV.
 *   4. Data we already legitimately hold for this lead.
 *   5. The manual path, which always works.
 *
 * What is deliberately absent is any attempt to fetch a linkedin.com page.
 * LinkedIn's own terms prohibit it, and the vendor that built the best-known
 * "profile URL in, JSON out" service was sued in January 2025 over exactly
 * that pattern and shut down six months later. The operator asked not to be
 * exposed to that, and the honest answer is that no code can make an
 * unauthorised fetch of a third party's profile safe.
 */

/* -------------------------------------------------------------------------- */
/* 1. LinkedInApprovedProvider                                                */
/* -------------------------------------------------------------------------- */

/**
 * LinkedIn's own APIs, for the case where they genuinely apply.
 *
 * They apply to exactly one situation: the person is sitting in front of the
 * app and authorises it. "Sign In with LinkedIn using OpenID Connect" then
 * returns their name, locale and email — their *own* profile, with their
 * consent. It does not return positions or education under the default
 * scopes, and there is no LinkedIn API at any tier that returns a third
 * party's profile from a URL.
 *
 * So this adapter is wired for the member-authorised flow and reports
 * honestly that it cannot help with an operator-pasted URL. When
 * LINKEDIN_CLIENT_ID is configured the public entry point can offer the
 * connect button; without it the adapter is simply unavailable.
 */
export const linkedInApprovedProvider: CareerProfileSource = {
  id: "linkedin_approved",
  label: "LinkedIn (member authorised)",

  available(input) {
    // Only ever available with an access token the member themselves granted.
    return Boolean(process.env.LINKEDIN_CLIENT_ID && input.linkedinSlug === null);
  },

  async resolve(): Promise<CareerProfileSourceResult> {
    return unresolved("linkedin_approved", "linkedin_import", {
      kind: "paste_profile",
      title: "LinkedIn cannot be read from a URL",
      detail:
        "LinkedIn's APIs only return a member's own profile, and only with " +
        "their consent. Paste the profile text instead — it takes about ten " +
        "seconds and produces the same result.",
    });
  },
};

/* -------------------------------------------------------------------------- */
/* 2. ThirdPartyProfileProvider                                               */
/* -------------------------------------------------------------------------- */

/**
 * A configured third-party profile-data vendor.
 *
 * Vendor-agnostic on purpose. The market here is volatile — the category
 * leader was litigated out of existence in 2025 — so pinning the codebase to
 * one vendor's request shape would be a liability of its own. Instead the
 * operator points three environment variables at whichever provider they have
 * a contract with, and a small mapping function reads the common response
 * shape.
 *
 * Two things keep this safe by default:
 *
 *   * it is off unless PROFILE_PROVIDER_URL and PROFILE_PROVIDER_API_KEY are
 *     both set, so nothing is called that the operator did not configure;
 *   * PROFILE_PROVIDER_TERMS_ACK must be set to "true", which is a deliberate
 *     speed bump. Whether a given vendor's terms permit enriching a cold
 *     prospect is a commercial judgement the operator has to make, and the
 *     code should not make it silently on their behalf.
 */
export const thirdPartyProfileProvider: CareerProfileSource = {
  id: "third_party",
  label: process.env.PROFILE_PROVIDER_NAME?.trim() || "Third-party provider",

  available(input) {
    return Boolean(
      input.linkedinUrl &&
        process.env.PROFILE_PROVIDER_URL?.trim() &&
        process.env.PROFILE_PROVIDER_API_KEY?.trim() &&
        process.env.PROFILE_PROVIDER_TERMS_ACK?.trim().toLowerCase() === "true",
    );
  },

  async resolve(input): Promise<CareerProfileSourceResult> {
    const endpoint = process.env.PROFILE_PROVIDER_URL?.trim();
    const apiKey = process.env.PROFILE_PROVIDER_API_KEY?.trim();
    const vendor = process.env.PROFILE_PROVIDER_NAME?.trim() || "provider";

    if (!endpoint || !apiKey || !input.linkedinUrl) {
      return unresolved("third_party", "linkedin_import", {
        kind: "configure_provider",
        title: "No profile provider configured",
        detail:
          "Set PROFILE_PROVIDER_URL, PROFILE_PROVIDER_API_KEY and " +
          "PROFILE_PROVIDER_TERMS_ACK to enable automatic resolution.",
      });
    }

    try {
      const url = new URL(endpoint);
      url.searchParams.set("url", input.linkedinUrl);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        // A sales workflow that hangs is a sales workflow that gets abandoned.
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });

      if (!response.ok) {
        console.error(`[career] ${vendor} responded ${response.status}`);
        return unresolved(
          "third_party",
          "linkedin_import",
          pasteFallback(),
          `${vendor} returned ${response.status}`,
        );
      }

      const payload: unknown = await response.json();
      const text = flattenVendorProfile(payload);
      if (!text) {
        return unresolved(
          "third_party",
          "linkedin_import",
          pasteFallback(),
          `${vendor} returned no usable profile`,
        );
      }

      const profile = buildCareerProfile({
        text,
        source: "linkedin_import",
        known: input.known,
      });

      return resolved("third_party", "linkedin_import", profile, `via ${vendor}`);
    } catch (error) {
      console.error("[career] third-party provider failed", error);
      return unresolved(
        "third_party",
        "linkedin_import",
        pasteFallback(),
        `${vendor} could not be reached`,
      );
    }
  },
};

/**
 * Flattens a vendor's JSON profile into the line-oriented text the normaliser
 * consumes.
 *
 * Written against the field names the common vendors share rather than any
 * one schema, and it fails to null rather than guessing when nothing matches
 * — an empty profile that silently becomes a preview is worse than an honest
 * fallback to the paste path.
 */
export function flattenVendorProfile(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;

  const str = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
  };

  const lines: string[] = [];

  const fullName =
    str("full_name", "fullName", "name") ??
    [str("first_name", "firstName"), str("last_name", "lastName")]
      .filter(Boolean)
      .join(" ")
      .trim();
  if (fullName) lines.push(fullName);

  const headline = str("headline", "occupation", "title", "sub_title");
  if (headline) lines.push(headline);

  const location = str("location", "city", "location_name", "geo");
  if (location) lines.push(location);

  const about = str("summary", "about", "description");
  if (about) lines.push("", "About", about);

  const experiences = asArray(data["experiences"] ?? data["experience"] ?? data["positions"]);
  if (experiences.length > 0) {
    lines.push("", "Experience");
    for (const raw of experiences) {
      const role = raw as Record<string, unknown>;
      const title = pickString(role, ["title", "position", "role"]);
      const company = pickString(role, ["company", "company_name", "organisation", "organization"]);
      const dates = pickString(role, ["date_range", "dateRange", "duration", "period"]);
      const header = [title, company, dates].filter(Boolean).join(" — ");
      if (header) lines.push(header);
      const description = pickString(role, ["description", "summary"]);
      if (description) {
        for (const bullet of description.split(/\n+/)) {
          const trimmed = bullet.trim();
          if (trimmed) lines.push(`• ${trimmed}`);
        }
      }
    }
  }

  const education = asArray(data["education"] ?? data["educations"]);
  if (education.length > 0) {
    lines.push("", "Education");
    for (const raw of education) {
      const entry = raw as Record<string, unknown>;
      const parts = [
        pickString(entry, ["degree_name", "degree", "field_of_study", "fieldOfStudy"]),
        pickString(entry, ["school", "school_name", "institution"]),
        pickString(entry, ["date_range", "ends_at", "year"]),
      ].filter(Boolean);
      if (parts.length > 0) lines.push(parts.join(" — "));
    }
  }

  const skills = asArray(data["skills"]);
  if (skills.length > 0) {
    const names = skills
      .map((skill) =>
        typeof skill === "string"
          ? skill
          : pickString(skill as Record<string, unknown>, ["name", "skill"]),
      )
      .filter((name): name is string => Boolean(name));
    if (names.length > 0) lines.push("", "Skills", names.join(", "));
  }

  const certifications = asArray(data["certifications"] ?? data["accomplishment_courses"]);
  if (certifications.length > 0) {
    const names = certifications
      .map((entry) =>
        typeof entry === "string"
          ? entry
          : pickString(entry as Record<string, unknown>, ["name", "title"]),
      )
      .filter((name): name is string => Boolean(name));
    if (names.length > 0) lines.push("", "Certifications", ...names);
  }

  const text = lines.join("\n").trim();
  // A name and a headline alone is not a profile worth analysing.
  return text.split("\n").filter(Boolean).length >= 6 ? text : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function pickString(
  source: Record<string, unknown>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* 3. ManualProfileProvider                                                   */
/* -------------------------------------------------------------------------- */

/**
 * A pasted profile. The workhorse.
 *
 * This is what the operator actually uses: they are already looking at the
 * profile, so select-all and paste costs them a few seconds and produces a
 * richer profile than most CVs. The cleanup in `linkedinPaste` is what makes
 * the result usable.
 */
export const manualProfileProvider: CareerProfileSource = {
  id: "manual",
  label: "Pasted profile",

  available(input) {
    return Boolean(input.pastedProfileText && input.pastedProfileText.trim().length >= 80);
  },

  async resolve(input): Promise<CareerProfileSourceResult> {
    const raw = input.pastedProfileText?.trim();
    if (!raw || raw.length < 80) {
      return unresolved("manual", "manual", pasteFallback());
    }

    const cleaned = cleanLinkedInPaste(raw);
    const header = cleaned.looksLikeLinkedIn
      ? extractPastedHeadline(cleaned.text)
      : { name: null, headline: null, location: null };

    const profile = buildCareerProfile({
      text: cleaned.text,
      // A LinkedIn paste is a profile import; anything else is manual entry.
      source: cleaned.looksLikeLinkedIn ? "linkedin_import" : "manual",
      known: {
        ...input.known,
        // The paste states the name outright, so it is confirmed — unlike a
        // name guessed from the URL slug.
        name: input.known?.name ?? header.name,
        nameConfirmed: header.name ? true : input.known?.nameConfirmed,
        headline: input.known?.headline ?? header.headline,
        location: input.known?.location ?? header.location,
      },
    });

    if (!isUsableProfile(profile)) {
      return unresolved(
        "manual",
        "manual",
        pasteFallback(),
        "The pasted text did not contain enough career detail.",
      );
    }

    return resolved(
      "manual",
      cleaned.looksLikeLinkedIn ? "linkedin_import" : "manual",
      profile,
      cleaned.looksLikeLinkedIn
        ? `Pasted LinkedIn profile (${cleaned.removedLines} interface lines removed)`
        : "Pasted profile text",
    );
  },
};

/* -------------------------------------------------------------------------- */
/* 4. CVProfileProvider                                                       */
/* -------------------------------------------------------------------------- */

export const cvProfileProvider: CareerProfileSource = {
  id: "cv",
  label: "CV",

  available(input) {
    return Boolean(input.cvText && input.cvText.trim().length >= 200);
  },

  async resolve(input): Promise<CareerProfileSourceResult> {
    const text = input.cvText?.trim();
    if (!text || text.length < 200) {
      return unresolved("cv", "cv", {
        kind: "upload_cv",
        title: "No readable CV text",
        detail: "Upload a PDF or Word CV, or paste the profile text instead.",
      });
    }

    const profile = buildCareerProfile({
      text,
      source: "cv",
      known: input.known,
      parserPageCount: input.cvPageCount ?? null,
    });

    if (!isUsableProfile(profile)) {
      return unresolved(
        "cv",
        "cv",
        pasteFallback(),
        "The CV parsed but carried too little career detail.",
      );
    }

    return resolved("cv", "cv", profile, "Parsed from CV");
  },
};

/* -------------------------------------------------------------------------- */
/* 5. LinkedInUrlProvider — identity only, never a profile                    */
/* -------------------------------------------------------------------------- */

/**
 * What a URL alone can honestly yield: a stable identifier and a probable
 * name. Never enough to build a preview on, and it does not claim to be —
 * `ok` is false and the fallback says what is needed.
 *
 * It exists so a lead created from nothing but a URL still gets a sensible
 * display name in the pipeline instead of "Unknown".
 */
export function identityFromUrl(url: string): {
  slug: string;
  canonicalUrl: string;
  name: string | null;
} | null {
  const ref = parseLinkedInProfile(url);
  if (!ref) return null;
  return {
    slug: ref.slug,
    canonicalUrl: ref.url,
    name: displayNameFromSlug(ref.slug),
  };
}

/* -------------------------------------------------------------------------- */
/* Shared                                                                     */
/* -------------------------------------------------------------------------- */

function pasteFallback() {
  return {
    kind: "paste_profile" as const,
    title: "Paste the profile to continue",
    detail:
      "Open the profile, select all, copy, and paste it below. Everything " +
      "after that is automatic.",
  };
}

/**
 * The bar a profile must clear to be worth analysing.
 *
 * Two roles, or one role with described work, or a headline plus skills. Set
 * here rather than in each adapter so every source is held to the same
 * standard — a thin profile produces a thin preview, and a thin preview sent
 * to a prospect is worse than no preview at all.
 */
export function isUsableProfile(profile: CareerProfile): boolean {
  const describedRoles = profile.experience.filter(
    (role) => role.bullets.length > 0,
  ).length;

  if (describedRoles >= 1) return true;
  if (profile.experience.length >= 2) return true;
  if (profile.positioning.about && profile.skills.length >= 3) return true;
  return Boolean(profile.positioning.headline && profile.skills.length >= 5);
}

export { looksLikeLinkedInPaste };
