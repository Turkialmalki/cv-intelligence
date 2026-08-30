/**
 * Shared shapes for the batch QA harness.
 *
 * Kept separate from the runner so the rule engine can be reasoned about (and
 * unit-tested) without pulling in the database client.
 */

import type { AnalysisResult } from "../../src/lib/analysis/schema";
import type { ReportNarrative } from "../../src/lib/report/narrative";
import type { DocumentPreview } from "../../src/lib/report/documentPreview";
import type { ServicePackage } from "../../src/lib/packages/client";

/** How a single check came out. FAIL is a defect; REVIEW needs a human. */
export type Verdict = "PASS" | "REVIEW" | "FAIL";

export interface QaFlag {
  /** Stable identifier, e.g. "R09_arabic_detected_as_english". */
  code: string;
  level: "REVIEW" | "FAIL";
  message: string;
  /** Whatever the rule looked at, for the JSON output. */
  detail?: unknown;
}

/** Everything one CV produced, before rules are applied. */
export interface CaseObservation {
  filename: string;
  path: string;
  sizeBytes: number;
  format: string | null;

  /** Populated once parsing succeeds. */
  extractedText: string;
  pageCount: number | null;
  characters: number;
  detectedLanguage: string;
  condition: string;

  candidateName: string | null;
  candidateNameConfident: boolean;
  targetRole: string | null;

  result: AnalysisResult | null;
  /** A second, independent run of the engine over identical input. */
  repeatResult: AnalysisResult | null;

  narrative: ReportNarrative | null;
  documentPreview: DocumentPreview | null;
  /** True when `buildDocumentPreview` declined to show a comparison. */
  comparisonSuppressed: boolean;

  recommendedPackageId: string | null;
  recommendedPackage: ServicePackage | null;

  /**
   * Why the production gate landed where it did, and what the held
   * calibration policy would have chosen. QA-only: never rendered to a
   * candidate, never persisted to the database.
   */
  productionReason: string | null;
  shadowPackageId: string | null;
  shadowReason: string | null;
  shadowDiffers: boolean;

  /** Null in dry-run mode. */
  leadId: string | null;
  analysisId: string | null;
  token: string | null;
  reportUrl: string | null;
  persisted: boolean;

  reportRenderStatus: "ok" | "failed" | "skipped";
  reportRenderDetail: string | null;
  httpStatus: number | null;

  parserWarnings: string[];
  analysisWarnings: string[];
  /** Anything that threw, phrased for a human. */
  errors: string[];

  /** Counts observed directly in the database for this test lead. */
  dbCounts: {
    analyses: number;
    cvDocuments: number;
    findings: number;
    improvements: number;
    orders: number;
    followUps: number;
    emailEvents: number;
  } | null;

  /** overall_score as actually stored on the analyses row. */
  storedOverallScore: number | null;
  storedPotentialScore: number | null;

  durationMs: number;
}

export interface CaseOutcome {
  observation: CaseObservation;
  flags: QaFlag[];
  verdict: Verdict;
}

export interface BatchConfig {
  batchId: string;
  inputDir: string;
  outputDir: string;
  dryRun: boolean;
  limit: number | null;
  targetRole: string | null;
  checkHttp: boolean;
  keep: boolean;
}

/** The tag written to `leads.source`. The only thing cleanup keys off. */
export function sourceTag(batchId: string): string {
  return `qa_test:${batchId}`;
}

export const QA_SOURCE_PREFIX = "qa_test:";

/**
 * `.invalid` is reserved by RFC 2606 and can never resolve, so a test lead
 * address is undeliverable by construction rather than by convention.
 */
export function qaEmail(batchId: string, index: number): string {
  return `qa+${batchId}+${String(index).padStart(3, "0")}@qa.invalid`;
}
