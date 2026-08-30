import { z } from "zod";

import type { GroundingIssue } from "./grounding";

/**
 * The shapes the rewrite pipeline passes around.
 *
 * Separated from the orchestrator so the client-facing contract and the tests
 * can import them without pulling in `server-only` or the Anthropic SDK.
 */

export type SectionKind =
  | "summary"
  | "experience"
  | "skills"
  | "education"
  | "note";

/** Where the published wording actually came from. */
export type RewriteOrigin =
  /** A model wrote it and it passed the grounding gate. */
  | "model"
  /** The deterministic rewriter improved it. No model involved. */
  | "deterministic"
  /** Nothing improved on the person's own wording, so it stands unchanged. */
  | "source";

export interface SectionRewrite {
  /** Stable within a document: `summary`, `experience:0`, `experience:0:2`. */
  id: string;
  kind: SectionKind;
  /** The person's own wording, verbatim. Never lost. */
  source: string;
  /** What the document publishes. Equals `source` when nothing was accepted. */
  proposed: string;
  origin: RewriteOrigin;
  /** Why a model result was refused, when one was. */
  issues: GroundingIssue[];
}

export interface RewriteReport {
  sections: SectionRewrite[];
  /** Rewrites a model produced and the gate accepted. */
  accepted: number;
  /** Rewrites a model produced and the gate refused. */
  rejected: number;
  /**
   * True when something needs a human before this is sent.
   *
   * Deliberately a flag on the output rather than a queue everything sits in:
   * review is opt-in for the profiles that earned it, so the default path from
   * source document to rendered preview has no human in it at all.
   */
  needsReview: boolean;
  reviewReasons: string[];
  provider: "none" | "anthropic";
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  /** USD, estimated from the vendor's published per-token rates. */
  estimatedCost: number;
}

/**
 * The stored form.
 *
 * The rewrite is persisted with the preview rather than recomputed per
 * request. With a model configured, recomputing would mean a few dozen API
 * calls every time somebody opened their own link — including the crawler
 * fetches and the reader's own refreshes — which is both a cost and a
 * correctness problem: two visits would show two different documents.
 *
 * Validated on the way out like every other stored document in this codebase,
 * so a row written by an older version cannot crash the page.
 */
export const groundingIssueSchema = z.object({
  section: z.string(),
  failure: z.enum([
    "invented_word",
    "invented_number",
    "too_short",
    "too_long",
    "register",
  ]),
  detail: z.string(),
});

export const sectionRewriteSchema = z.object({
  id: z.string(),
  kind: z.enum(["summary", "experience", "skills", "education", "note"]),
  source: z.string(),
  proposed: z.string(),
  origin: z.enum(["model", "deterministic", "source"]),
  issues: z.array(groundingIssueSchema).default([]),
});

export const rewriteReportSchema = z.object({
  sections: z.array(sectionRewriteSchema).default([]),
  accepted: z.number().int().min(0).default(0),
  rejected: z.number().int().min(0).default(0),
  needsReview: z.boolean().default(false),
  reviewReasons: z.array(z.string()).default([]),
  provider: z.enum(["none", "anthropic"]).default("none"),
  model: z.string().nullable().default(null),
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  estimatedCost: z.number().min(0).default(0),
});

export function emptyReport(provider: "none" | "anthropic" = "none"): RewriteReport {
  return {
    sections: [],
    accepted: 0,
    rejected: 0,
    needsReview: false,
    reviewReasons: [],
    provider,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCost: 0,
  };
}
