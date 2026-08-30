import { z } from "zod";

/**
 * The canonical career profile.
 *
 * One shape, whatever the source. A LinkedIn import, a CV, a pasted profile
 * and an existing customer's stored analysis all normalise into this, and
 * nothing downstream — the presence analysis, the intelligence layer, the
 * preview page — knows or cares which one it was.
 *
 * The rule that makes the whole product defensible lives here: every fact
 * carries provenance, and `ai_inference` is a provenance value like any
 * other. A field derived by inference is never rendered as a confirmed fact;
 * the preview labels it, and the quality gate refuses to publish a preview
 * whose load-bearing claims are all inferred.
 */

export const EVIDENCE_SOURCES = [
  "linkedin_import",
  "linkedin_url",
  "cv",
  "manual",
  "existing_customer",
  "ai_inference",
] as const;

export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

/** Human labels, used wherever provenance is shown to the operator. */
export const EVIDENCE_LABELS: Record<EvidenceSource, { en: string; ar: string }> =
  {
    linkedin_import: { en: "Profile import", ar: "استيراد الملف" },
    linkedin_url: { en: "LinkedIn URL", ar: "رابط لينكدإن" },
    cv: { en: "CV", ar: "السيرة الذاتية" },
    manual: { en: "Manual entry", ar: "إدخال يدوي" },
    existing_customer: { en: "Existing customer data", ar: "بيانات عميل حالي" },
    ai_inference: { en: "AI inference", ar: "استنتاج آلي" },
  };

/** Sources that assert something the person themselves put on record. */
export const CONFIRMED_SOURCES: ReadonlySet<EvidenceSource> = new Set([
  "linkedin_import",
  "cv",
  "manual",
  "existing_customer",
]);

export const evidenceSourceSchema = z.enum(EVIDENCE_SOURCES);

export const profileEvidenceSchema = z.object({
  /** Dotted path of the field this supports, e.g. "experience.0.title". */
  field: z.string().min(1),
  source: evidenceSourceSchema,
  /** Verbatim text from the source that supports the field, when there is any. */
  quote: z.string().nullable().default(null),
  /** 0–1. Only `1` means "stated outright by the source". */
  confidence: z.number().min(0).max(1),
});
export type ProfileEvidence = z.infer<typeof profileEvidenceSchema>;

export const experienceSchema = z.object({
  title: z.string().nullable(),
  organization: z.string().nullable(),
  location: z.string().nullable(),
  startYear: z.number().int().nullable(),
  endYear: z.number().int().nullable(),
  isCurrent: z.boolean(),
  /** The person's own wording, verbatim. Never paraphrased on the way in. */
  bullets: z.array(z.string()),
  rawDateText: z.string().nullable(),
});
export type Experience = z.infer<typeof experienceSchema>;

export const educationSchema = z.object({
  credential: z.string().nullable(),
  institution: z.string().nullable(),
  year: z.number().int().nullable(),
  raw: z.string(),
});
export type Education = z.infer<typeof educationSchema>;

export const certificationSchema = z.object({
  name: z.string(),
  issuer: z.string().nullable(),
  year: z.number().int().nullable(),
});
export type Certification = z.infer<typeof certificationSchema>;

export const skillSchema = z.object({
  name: z.string(),
  /** Number of distinct places in the source the skill appears. */
  mentions: z.number().int().min(1),
});
export type Skill = z.infer<typeof skillSchema>;

export const projectSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
});
export type Project = z.infer<typeof projectSchema>;

export const achievementSchema = z.object({
  text: z.string(),
  /** True when the person's own wording already carries a figure. */
  quantified: z.boolean(),
  /** Where in the profile it was found, for the operator's benefit. */
  context: z.string().nullable(),
});
export type Achievement = z.infer<typeof achievementSchema>;

export const SENIORITY_LEVELS = [
  "entry",
  "mid",
  "senior",
  "lead",
  "executive",
  "unknown",
] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];

export const careerProfileSchema = z.object({
  identity: z.object({
    name: z.string().nullable(),
    /** First name only — what the preview greets them with. */
    firstName: z.string().nullable(),
    location: z.string().nullable(),
    currentTitle: z.string().nullable(),
    industry: z.string().nullable(),
    /**
     * False when the name was derived rather than read — a LinkedIn slug,
     * for instance. The preview will not greet someone by an unconfirmed
     * name, and the quality gate flags it.
     */
    nameConfirmed: z.boolean(),
    /**
     * A real photograph of this person, when the application legitimately has
     * one — uploaded by the operator, or returned by a provider whose terms
     * permit it.
     *
     * Never generated and never substituted. The preview shows a monogram
     * when this is absent, because a stock portrait next to somebody's real
     * name is a fabrication in the most visible position on the page.
     */
    profileImageUrl: z.string().url().nullable().default(null),
    /**
     * Where the photograph came from, and whether anybody checked.
     *
     * Provenance is the whole reason a photograph is allowed on this page at
     * all. `uploaded` and `manual_url` mean the operator put it there and is
     * accountable for it; `provider` means a data provider whose terms permit
     * redistribution returned it; `existing` means the person is already a
     * customer and supplied it themselves.
     *
     * Nothing scraped, nothing generated, nothing stock. If this cannot be
     * filled in honestly, the field above stays null and the showroom draws a
     * monogram instead.
     */
    profileImageSource: z
      .object({
        source: z.enum(["uploaded", "provider", "existing", "manual_url"]),
        verified: z.boolean(),
      })
      .nullable()
      .default(null),
  }),

  positioning: z.object({
    headline: z.string().nullable(),
    about: z.string().nullable(),
  }),

  experience: z.array(experienceSchema),
  education: z.array(educationSchema),
  certifications: z.array(certificationSchema),
  skills: z.array(skillSchema),
  projects: z.array(projectSchema),
  achievements: z.array(achievementSchema),

  inferred: z.object({
    yearsExperience: z.number().min(0).nullable(),
    seniority: z.enum(SENIORITY_LEVELS),
    careerThemes: z.array(z.string()),
    probableTargetRoles: z.array(z.string()),
  }),

  language: z.enum(["en", "ar", "mixed", "unknown"]),
  provenance: z.array(profileEvidenceSchema),

  /**
   * Every verbatim line the source supplied, lower-cased and folded.
   *
   * This is what makes §4 enforceable rather than aspirational: the quality
   * gate checks each generated claim against this corpus, so a metric or an
   * employer that never appeared in the source cannot survive to publication.
   * It is never sent to the browser.
   */
  evidenceCorpus: z.array(z.string()),
});

export type CareerProfile = z.infer<typeof careerProfileSchema>;

/* -------------------------------------------------------------------------- */
/* Construction helpers                                                       */
/* -------------------------------------------------------------------------- */

export function emptyProfile(): CareerProfile {
  return {
    identity: {
      name: null,
      firstName: null,
      location: null,
      currentTitle: null,
      industry: null,
      nameConfirmed: false,
      profileImageUrl: null,
      profileImageSource: null,
    },
    positioning: { headline: null, about: null },
    experience: [],
    education: [],
    certifications: [],
    skills: [],
    projects: [],
    achievements: [],
    inferred: {
      yearsExperience: null,
      seniority: "unknown",
      careerThemes: [],
      probableTargetRoles: [],
    },
    language: "unknown",
    provenance: [],
    evidenceCorpus: [],
  };
}

/**
 * The profile as the browser is allowed to see it.
 *
 * The evidence corpus is the person's raw source text and has no business
 * leaving the server — the preview renders derived statements, not the
 * document they came from.
 */
export function toPublicProfile(
  profile: CareerProfile,
): Omit<CareerProfile, "evidenceCorpus"> {
  const { evidenceCorpus: _evidenceCorpus, ...rest } = profile;
  return rest;
}

/** First name, for the hero line. Never returns an unconfirmed name. */
export function greetingName(profile: CareerProfile): string | null {
  if (!profile.identity.nameConfirmed) return null;
  return profile.identity.firstName ?? profile.identity.name;
}

export function evidenceFor(
  profile: CareerProfile,
  fieldPrefix: string,
): ProfileEvidence[] {
  return profile.provenance.filter((entry) =>
    entry.field === fieldPrefix || entry.field.startsWith(`${fieldPrefix}.`),
  );
}

/** Whether anything about this field came from a source the person authored. */
export function isConfirmed(
  profile: CareerProfile,
  fieldPrefix: string,
): boolean {
  return evidenceFor(profile, fieldPrefix).some((entry) =>
    CONFIRMED_SOURCES.has(entry.source),
  );
}

/**
 * How much of the profile rests on something the person actually wrote.
 *
 * Used by the quality gate and by the offer engine's confidence: a profile
 * assembled almost entirely from inference is not one to build a sales claim
 * on, however plausible it reads.
 */
export function confirmedRatio(profile: CareerProfile): number {
  if (profile.provenance.length === 0) return 0;
  const confirmed = profile.provenance.filter((entry) =>
    CONFIRMED_SOURCES.has(entry.source),
  ).length;
  return confirmed / profile.provenance.length;
}
