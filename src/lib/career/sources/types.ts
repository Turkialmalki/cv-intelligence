import type { CareerProfile, EvidenceSource } from "../profile";

/**
 * Profile acquisition, behind an adapter.
 *
 * The intelligence engine never learns where a profile came from. That is the
 * point: today the reliable sources are a CV and a pasted profile, tomorrow it
 * might be an approved partner API, and nothing downstream should have to
 * change when that happens.
 */

export interface ProfileSourceInput {
  linkedinUrl?: string | null;
  linkedinSlug?: string | null;
  /** Raw text pasted by the operator or the candidate. */
  pastedProfileText?: string | null;
  /** Extracted text of an uploaded CV. */
  cvText?: string | null;
  cvPageCount?: number | null;
  /** Set when the lead already exists and may have stored documents. */
  leadId?: string | null;
  known?: {
    name?: string | null;
    nameConfirmed?: boolean;
    headline?: string | null;
    location?: string | null;
    targetRole?: string | null;
  };
  locale: "en" | "ar";
}

/**
 * What the operator must do when nothing could be resolved automatically.
 *
 * A failure that does not say what to do next is a dead end, and a dead end
 * in the middle of a sales workflow means the lead is never contacted.
 */
export interface FallbackInstruction {
  /** Which input would unblock this lead. */
  kind: "paste_profile" | "upload_cv" | "configure_provider";
  title: string;
  detail: string;
}

export interface CareerProfileSourceResult {
  ok: boolean;
  profile: CareerProfile | null;
  /** Provenance stamped on the fields this adapter produced. */
  source: EvidenceSource;
  /** The adapter's own id, recorded on the preview for the operator. */
  sourceId: string;
  /** Short human description, e.g. "Pasted LinkedIn profile (42 lines)". */
  detail: string | null;
  fallback: FallbackInstruction | null;
}

export interface CareerProfileSource {
  readonly id: string;
  readonly label: string;
  /** False when the adapter has no configuration or no input to work with. */
  available(input: ProfileSourceInput): boolean;
  resolve(input: ProfileSourceInput): Promise<CareerProfileSourceResult>;
}

export function unresolved(
  sourceId: string,
  source: EvidenceSource,
  fallback: FallbackInstruction | null = null,
  detail: string | null = null,
): CareerProfileSourceResult {
  return { ok: false, profile: null, source, sourceId, detail, fallback };
}

export function resolved(
  sourceId: string,
  source: EvidenceSource,
  profile: CareerProfile,
  detail: string | null = null,
): CareerProfileSourceResult {
  return { ok: true, profile, source, sourceId, detail, fallback: null };
}
