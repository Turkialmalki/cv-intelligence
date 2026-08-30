import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { rewriteBullet, rewriteSummary } from "../../analysis/rewrite";
import { sameWords } from "../../analysis/text";

import { careerAiModel, careerAiProvider, estimateCost } from "../ai";
import type { CareerProfile } from "../profile";

import { retainsEntities, verifyRewrite, type GroundingIssue } from "./grounding";
import { planSections, type SectionRequest } from "./plan";
import { promptFor, userPromptFor } from "./prompts";
import {
  emptyReport,
  type RewriteReport,
  type SectionRewrite,
} from "./types";

/**
 * Source document in, publishable rewrite out, with nobody in the middle.
 *
 * The goal this serves is that the owner never writes a CV by hand again, so
 * the default path has no human step in it. That is only defensible because
 * every line the pipeline emits has passed `verifyRewrite`, and because the
 * one thing it will not do is fill a gap: a thin profile produces a short CV,
 * never an invented one.
 *
 * ## Degradation is the normal case, not the error case
 *
 * With no model configured this still works. Every section falls back to the
 * deterministic rewriter that has been in the product since the beginning, and
 * the output is a real, improved CV — just a more conservative one. That is
 * why `CAREER_AI_PROVIDER` being unset is a supported configuration rather
 * than a broken one, and why the tests run in it.
 *
 * A model failure mid-run is the same story per section: that section keeps
 * its deterministic wording and the rest of the document is unaffected.
 */

/* -------------------------------------------------------------------------- */
/* Concurrency                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Calls in flight at once.
 *
 * Section-scoped prompts mean a long CV is a few dozen small requests rather
 * than one large one. Six keeps a typical profile under a couple of seconds
 * without putting a burst through the account's rate limit — and a rate-limit
 * rejection here is silent, since it degrades to deterministic wording.
 */
const CONCURRENCY = 6;

/** Hard ceiling on calls per profile, so one pathological CV cannot run away. */
const MAX_CALLS = 40;

async function mapLimited<In, Out>(
  items: readonly In[],
  limit: number,
  worker: (item: In, index: number) => Promise<Out>,
): Promise<Out[]> {
  const results = new Array<Out>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!, index);
    }
  });

  await Promise.all(runners);
  return results;
}

/* -------------------------------------------------------------------------- */
/* Deterministic fallback                                                     */
/* -------------------------------------------------------------------------- */

function deterministicRewrite(
  request: SectionRequest,
  language: "en" | "ar",
): SectionRewrite {
  const result =
    request.kind === "summary"
      ? rewriteSummary(request.source, language)
      : request.kind === "experience"
        ? rewriteBullet(request.source, language)
        : { text: request.source, changed: false };

  const changed = result.changed && !sameWords(result.text, request.source);

  return {
    id: request.id,
    kind: request.kind,
    source: request.source,
    proposed: changed ? result.text : request.source,
    origin: changed ? "deterministic" : "source",
    issues: [],
  };
}

/* -------------------------------------------------------------------------- */
/* Model path                                                                 */
/* -------------------------------------------------------------------------- */

interface CallOutcome {
  section: SectionRewrite;
  inputTokens: number;
  outputTokens: number;
}

async function rewriteSection(
  client: Anthropic,
  model: string,
  request: SectionRequest,
  language: "en" | "ar",
): Promise<CallOutcome> {
  const fallback = deterministicRewrite(request, language);
  const spec = promptFor(request.kind, language);

  let text: string;
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    const response = await client.messages.create({
      model,
      max_tokens: spec.maxTokens,
      system: spec.system,
      messages: [
        { role: "user", content: userPromptFor(request.source, request.corpus) },
      ],
    });

    inputTokens = response.usage.input_tokens;
    outputTokens = response.usage.output_tokens;

    text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();
  } catch (error) {
    // A model outage costs prose quality and nothing else. The section keeps
    // its deterministic wording and the document is still publishable.
    console.error(`[career/rewrite] ${request.id} failed`, error);
    return { section: fallback, inputTokens: 0, outputTokens: 0 };
  }

  if (!text || text === "INSUFFICIENT") {
    return { section: fallback, inputTokens, outputTokens };
  }

  // Models like to wrap a single rewritten line in quotes. Stripping a
  // symmetrical pair is presentation, not content, so it happens before the
  // gate rather than causing a rejection.
  const candidate = text.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();

  const verdict = verifyRewrite(request.source, candidate, {
    section: request.id,
    corpus: request.corpus ?? undefined,
    maxLength: request.kind === "summary" ? 700 : 400,
  });

  const dropped = retainsEntities(request.source, candidate, request.entities);
  const issues: GroundingIssue[] = [...verdict.issues];
  if (dropped.length > 0) {
    issues.push({
      section: request.id,
      failure: "invented_word",
      detail: `dropped: ${dropped.join(", ")}`,
    });
  }

  if (issues.length > 0) {
    // Refused. The person's own wording, or the deterministic improvement of
    // it, is published instead — never the ungrounded line.
    return {
      section: { ...fallback, issues },
      inputTokens,
      outputTokens,
    };
  }

  return {
    section: {
      id: request.id,
      kind: request.kind,
      source: request.source,
      proposed: candidate,
      origin: "model",
      issues: [],
    },
    inputTokens,
    outputTokens,
  };
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export interface RewriteOptions {
  /** Force the deterministic path regardless of configuration. */
  deterministicOnly?: boolean;
}

/**
 * Rewrites every rewritable section of a profile.
 *
 * Never throws. The worst outcome is a report whose sections all carry their
 * deterministic wording, which is a working CV.
 */
export async function rewriteCareerDocument(
  profile: CareerProfile,
  options: RewriteOptions = {},
): Promise<RewriteReport> {
  const language: "en" | "ar" = profile.language === "ar" ? "ar" : "en";
  const plan = planSections(profile);

  const provider = options.deterministicOnly ? "none" : careerAiProvider();

  if (provider === "none" || plan.length === 0) {
    const report = emptyReport("none");
    report.sections = plan.map((request) => deterministicRewrite(request, language));
    return finalise(report, profile);
  }

  const model = careerAiModel();
  const client = new Anthropic();

  // Beyond the ceiling the tail keeps its deterministic wording rather than
  // the document being truncated. A CV with sixty bullets is real; sixty
  // billed calls for one preview is not.
  const called = plan.slice(0, MAX_CALLS);
  const skipped = plan.slice(MAX_CALLS);

  const outcomes = await mapLimited(called, CONCURRENCY, (request) =>
    rewriteSection(client, model, request, language),
  );

  const report = emptyReport("anthropic");
  report.model = model;
  report.sections = [
    ...outcomes.map((outcome) => outcome.section),
    ...skipped.map((request) => deterministicRewrite(request, language)),
  ];
  report.inputTokens = outcomes.reduce((sum, o) => sum + o.inputTokens, 0);
  report.outputTokens = outcomes.reduce((sum, o) => sum + o.outputTokens, 0);
  report.estimatedCost = estimateCost(model, report.inputTokens, report.outputTokens);

  return finalise(report, profile);
}

/**
 * Totals the report and decides whether a human should look at it.
 *
 * Review is opt-in by exception. A profile where everything passed goes
 * straight to a rendered preview; one where the gate refused repeatedly is
 * flagged, because a model failing containment several times on the same
 * profile usually means the source itself is malformed — a CV parsed into the
 * wrong fields will produce exactly that signature.
 */
function finalise(report: RewriteReport, profile: CareerProfile): RewriteReport {
  report.accepted = report.sections.filter((s) => s.origin === "model").length;
  report.rejected = report.sections.filter((s) => s.issues.length > 0).length;

  const reasons: string[] = [];

  if (report.sections.length === 0) {
    reasons.push("Nothing in this profile was substantial enough to rewrite.");
  }

  // A single refusal is the gate working as designed and is not worth a
  // human's time. A third of them failing is a signal about the source.
  if (
    report.sections.length >= 3 &&
    report.rejected > report.sections.length / 3
  ) {
    reasons.push(
      `${report.rejected} of ${report.sections.length} rewrites failed grounding.`,
    );
  }

  const invented = report.sections.flatMap((section) =>
    section.issues.filter((issue) => issue.failure === "invented_number"),
  );
  if (invented.length > 0) {
    reasons.push(
      `A figure was invented and refused in: ${invented
        .map((issue) => issue.section)
        .join(", ")}.`,
    );
  }

  if (!profile.identity.nameConfirmed) {
    reasons.push("The name on this profile was derived rather than read.");
  }

  report.reviewReasons = reasons;
  report.needsReview = reasons.length > 0;
  return report;
}

export { verifyRewrite, retainsEntities } from "./grounding";
export type { GroundingIssue } from "./grounding";
export { planSections, usableBullets, usableSummary } from "./plan";
export type { RewriteReport, SectionRewrite, SectionKind } from "./types";
