#!/usr/bin/env npx tsx
/**
 * Batch QA harness.
 *
 * Runs a folder of real CVs through the *production* admin pipeline and
 * reports on what came out. It exists because the failure modes that matter
 * (an Arabic CV read as English, a rewrite that invents a number, a weak CV
 * that produces no before/after) are invisible to unit tests and obvious the
 * moment you look at forty real documents side by side.
 *
 *   npm run qa:batch -- --limit 3
 *   npm run qa:batch -- --dir ./test-cvs
 *   npm run qa:batch -- --dry-run              # no database writes at all
 *   npm run qa:cleanup -- --batch qa_20260824_1530
 *
 * ---------------------------------------------------------------------------
 * What this reuses, and what it deliberately does not
 * ---------------------------------------------------------------------------
 * Every step below is the same function the admin's "analyse for lead" flow
 * calls, in the same order, with the same arguments. Nothing is
 * reimplemented, and no internal is reached past its validation:
 *
 *   validateUpload → parseDocument → analyzeCV → persistAnalysis
 *   → recordReportEvent → advanceLeadStatus
 *   → getReportByToken → buildNarrative → getServicePackages
 *   → getExtractedText → buildDocumentPreview
 *
 * The one thing it cannot reuse is `analyzeForLeadAction` itself: that is a
 * Next.js server action whose first line is `requireAdmin()`, a cookie-session
 * check that has no meaning outside a request. The harness stands exactly
 * where the action stands *after* that guard passes — it requires the service
 * role key to be present locally, which is the same trust boundary.
 *
 * Nothing here can email, charge or chase anyone. `sendReportEmail`,
 * `sendLifecycleEmail`, `syncFollowUps`, `createOrGetPendingOrder` and the
 * checkout route are never imported, and the admin analysis path does not
 * call them either — follow-ups are queued by `sendReportAction`, which this
 * harness never touches. That is asserted per CV rather than assumed: after
 * each case the test lead is checked for orders, follow-ups and email events,
 * and any of them is a FAIL.
 *
 * ---------------------------------------------------------------------------
 * Isolation
 * ---------------------------------------------------------------------------
 * Every record created carries the batch id four ways:
 *
 *   leads.source      = "qa_test:<batchId>"   ← the only key cleanup uses
 *   leads.email       = qa+<batchId>+NNN@qa.invalid   (RFC 2606 — undeliverable)
 *   leads.name        = "[QA] <batchId> <filename>"
 *   leads.admin_notes = the batch id and the source file
 *
 * and is marked `do_not_contact`, so even a later accidental click on "send
 * report" in the admin UI is refused by `sendReportAction`.
 *
 * `leads.source` is free text with no constraint, so this adds no schema
 * change. Deleting a lead cascades to its documents, analyses, findings,
 * improvements and report events, which is why cleanup only ever deletes
 * leads — and only leads carrying the tag.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

import { analyzeCV } from "../../src/lib/analysis/engine";
import { normalizeCV } from "../../src/lib/analysis/normalize";
import type { AnalysisResult } from "../../src/lib/analysis/schema";
import { reportUrl } from "../../src/lib/appUrl";
import {
  advanceLeadStatus,
  createLead,
  recordReportEvent,
  updateLead,
} from "../../src/lib/crm/repository";
import { getServicePackages } from "../../src/lib/packages";
import type { ServicePackage } from "../../src/lib/packages/client";
import {
  FileTooLargeError,
  UnsupportedFileError,
  conditionMessage,
  parseDocument,
  validateUpload,
} from "../../src/lib/parsing";
import { buildDocumentPreview } from "../../src/lib/report/documentPreview";
import { buildNarrative } from "../../src/lib/report/narrative";
import { applyNarrativeOverrides } from "../../src/lib/report/overrides";
import { getExtractedText, getReportByToken, persistAnalysis } from "../../src/lib/repository";
import { tryGetServiceClient } from "../../src/lib/supabase/admin";

import { printCaseLine, printSummary, writeCsv, writeJson, writeQaReport } from "./output";
import { evaluateConsistency, evaluateRules, verdictFor } from "./rules";
import { policyA, policyD } from "./shadow";
import { qaEmail, sourceTag, type BatchConfig, type CaseObservation, type CaseOutcome } from "./types";

const SUPPORTED = new Set([".pdf", ".docx", ".txt"]);

const MIME_FOR: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
};

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

/** `qa_YYYYMMDD_HHMM` in local time — readable, sortable, unique per minute. */
function makeBatchId(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `qa_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `_${pad(now.getHours())}${pad(now.getMinutes())}`
  );
}

function flagValue(args: string[], name: string): string | null {
  const index = args.indexOf(name);
  if (index < 0) return null;
  return args[index + 1] ?? null;
}

function parseArgs(args: string[]): BatchConfig {
  const batchId = flagValue(args, "--batch") ?? makeBatchId();
  const dirArg = flagValue(args, "--dir") ?? "./test-cvs";
  const inputDir = resolve(dirArg);
  const outputDir = resolve(flagValue(args, "--out") ?? join("qa-runs", batchId));
  const limitArg = flagValue(args, "--limit");

  return {
    batchId,
    inputDir,
    outputDir,
    dryRun: args.includes("--dry-run"),
    limit: limitArg ? Number(limitArg) : null,
    targetRole: flagValue(args, "--target-role"),
    checkHttp: args.includes("--http"),
    keep: !args.includes("--cleanup"),
  };
}

/**
 * Optional per-CV metadata, as a sidecar next to the file.
 *
 * `candidate-18.pdf` may be accompanied by `candidate-18.meta.json` holding
 * `{ "targetRole": "...", "jobDescription": "..." }`. This is how the harness
 * exercises the job-match path without a product change — the admin form has
 * the same two fields.
 */
interface CaseMeta {
  targetRole?: string;
  jobDescription?: string;
}

function readMeta(path: string): CaseMeta {
  const sidecar = path.replace(/\.[^.]+$/, ".meta.json");
  if (!existsSync(sidecar)) return {};
  try {
    const parsed = JSON.parse(readFileSync(sidecar, "utf-8")) as CaseMeta;
    return {
      targetRole: typeof parsed.targetRole === "string" ? parsed.targetRole : undefined,
      jobDescription:
        typeof parsed.jobDescription === "string" ? parsed.jobDescription : undefined,
    };
  } catch {
    return {};
  }
}

/* -------------------------------------------------------------------------- */
/* Per-CV pipeline                                                            */
/* -------------------------------------------------------------------------- */

function blankObservation(path: string): CaseObservation {
  return {
    filename: basename(path),
    path,
    sizeBytes: 0,
    format: null,
    extractedText: "",
    pageCount: null,
    characters: 0,
    detectedLanguage: "unknown",
    condition: "unreadable",
    candidateName: null,
    candidateNameConfident: false,
    targetRole: null,
    result: null,
    repeatResult: null,
    narrative: null,
    documentPreview: null,
    comparisonSuppressed: false,
    recommendedPackageId: null,
    recommendedPackage: null,
    productionReason: null,
    shadowPackageId: null,
    shadowReason: null,
    shadowDiffers: false,
    leadId: null,
    analysisId: null,
    token: null,
    reportUrl: null,
    persisted: false,
    reportRenderStatus: "skipped",
    reportRenderDetail: null,
    httpStatus: null,
    parserWarnings: [],
    analysisWarnings: [],
    errors: [],
    dbCounts: null,
    storedOverallScore: null,
    storedPotentialScore: null,
    durationMs: 0,
  };
}

/**
 * Observations about the extraction itself, independent of the score.
 *
 * These are the things that make a report quietly wrong rather than visibly
 * broken — a PDF that collapsed into one line still scores, it just scores
 * nonsense.
 */
function collectParserWarnings(
  observation: CaseObservation,
  text: string,
  pageCount: number | null,
): string[] {
  const warnings: string[] = [];
  const message = conditionMessage(observation.condition as never);
  if (message) warnings.push(`condition=${observation.condition}`);

  const lines = text.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length > 0) {
    const longest = Math.max(...lines.map((line) => line.length));
    if (lines.length < 5 && text.length > 400) {
      warnings.push(`only ${lines.length} line(s) recovered — line structure was lost`);
    }
    if (longest > 600) {
      warnings.push(`longest line is ${longest} chars — probable layout collapse`);
    }
  }

  if (pageCount === null && observation.format === "pdf") {
    warnings.push("PDF reported no page count");
  }
  if (pageCount && pageCount > 0 && text.length / pageCount < 400) {
    warnings.push(`${Math.round(text.length / pageCount)} chars/page — sparse extraction`);
  }
  // Presentation forms should have been folded to base letters by NFKC.
  if (/[ﭐ-﻿]/.test(text)) {
    warnings.push("Arabic presentation forms survived normalisation");
  }
  if (/�/.test(text)) warnings.push("replacement characters present — encoding damage");

  return warnings;
}

function collectAnalysisWarnings(result: AnalysisResult, text: string): string[] {
  const warnings: string[] = [];
  const message = conditionMessage(result.condition);
  if (message) warnings.push(message);

  if (result.findings.length === 0) warnings.push("no findings produced");
  if (result.comparison.length === 0) warnings.push("no before/after lines produced");
  if (result.priorities.length === 0) warnings.push("no priority actions produced");
  if (result.sections.length === 0) warnings.push("no sections detected");
  if (!result.candidate.nameConfident) warnings.push("candidate name not confidently extracted");

  const doc = normalizeCV(text);
  if (doc.experience.length === 0) warnings.push("no experience entries resolved");
  else {
    const undated = doc.experience.filter((entry) => entry.dateRange === null).length;
    if (undated > 0) warnings.push(`${undated}/${doc.experience.length} experience entries have no dates`);
  }
  if (doc.skills.length === 0) warnings.push("no skills extracted");

  // The comparison section labels prose-sourced rewrites as coming from the
  // document at large; worth surfacing because it means no experience section
  // was parsed.
  if (result.comparison.some((line) => line.section === "document")) {
    warnings.push("before/after fell back to document prose (no structured experience found)");
  }

  return warnings;
}

async function runCase(
  path: string,
  index: number,
  config: BatchConfig,
  packages: ServicePackage[],
): Promise<CaseObservation> {
  const started = Date.now();
  const observation = blankObservation(path);
  const meta = readMeta(path);
  const targetRole = meta.targetRole ?? config.targetRole ?? null;
  const jobDescription = meta.jobDescription ?? null;
  observation.targetRole = targetRole;

  /* 1. Validate the file — production validation, not a copy of it -------- */
  const stats = statSync(path);
  observation.sizeBytes = stats.size;
  const extension = extname(path).toLowerCase();
  const mimeType = MIME_FOR[extension] ?? "application/octet-stream";

  try {
    validateUpload({ size: stats.size, name: basename(path), type: mimeType });
  } catch (error) {
    observation.errors.push(
      error instanceof FileTooLargeError || error instanceof UnsupportedFileError
        ? error.message
        : `Validation failed: ${String(error)}`,
    );
    observation.durationMs = Date.now() - started;
    return observation;
  }

  /* 2. Create the temporary test lead ------------------------------------ */
  // Exactly what `createLeadAction` writes, with the QA tagging on top.
  if (!config.dryRun) {
    try {
      const leadId = await createLead({
        name: `[QA] ${config.batchId} ${basename(path)}`.slice(0, 120),
        email: qaEmail(config.batchId, index),
        linkedinUrl: null,
        targetRole,
        targetCompany: null,
        localePref: "en",
        source: sourceTag(config.batchId),
        adminNotes:
          `Automated QA batch ${config.batchId}. Source file: ${basename(path)}. ` +
          `Safe to delete: npm run qa:cleanup -- --batch ${config.batchId}`,
      });
      observation.leadId = leadId;

      // Belt and braces: even if someone later opens this lead in /admin and
      // clicks "send report", `sendReportAction` refuses on do_not_contact.
      await updateLead(leadId, { doNotContact: true });
    } catch (error) {
      observation.errors.push(`Could not create the test lead: ${String(error)}`);
      observation.durationMs = Date.now() - started;
      return observation;
    }

    // The admin action moves the lead to "analyzing" before it parses.
    await advanceLeadStatus(observation.leadId, "analyzing");
  }

  /* 3-5. Parse: extraction, language detection, candidate details --------- */
  let parsed;
  try {
    parsed = await parseDocument(readFileSync(path), basename(path), mimeType);
  } catch (error) {
    observation.errors.push(
      error instanceof UnsupportedFileError || error instanceof FileTooLargeError
        ? error.message
        : `Parsing threw: ${String(error)}`,
    );
    observation.durationMs = Date.now() - started;
    return observation;
  }

  observation.format = parsed.format;
  observation.extractedText = parsed.text;
  observation.pageCount = parsed.pageCount;
  observation.characters = parsed.characters;
  observation.detectedLanguage = parsed.language;
  observation.condition = parsed.condition;
  observation.parserWarnings = collectParserWarnings(observation, parsed.text, parsed.pageCount);

  // The admin action refuses to score a document it could not read. Matching
  // that matters: a score invented from an image-only PDF is the single worst
  // thing this pipeline could produce.
  if (parsed.condition === "image_based_document" || parsed.condition === "unreadable") {
    observation.errors.push(
      conditionMessage(parsed.condition) ?? "Document has no readable text.",
    );
    observation.durationMs = Date.now() - started;
    return observation;
  }

  /* 6-11. Analysis: score, potential, findings, comparison, positioning --- */
  let result: AnalysisResult;
  try {
    result = analyzeCV({
      text: parsed.text,
      parserPageCount: parsed.pageCount,
      condition: parsed.condition,
      jobDescription,
      targetRole,
    });
  } catch (error) {
    observation.errors.push(`Analysis threw: ${String(error)}`);
    observation.durationMs = Date.now() - started;
    return observation;
  }

  observation.result = result;
  observation.candidateName = result.candidate.name;
  observation.candidateNameConfident = result.candidate.nameConfident;
  observation.analysisWarnings = collectAnalysisWarnings(result, parsed.text);

  // Consistency check C1: an independent second run over identical input.
  try {
    observation.repeatResult = analyzeCV({
      text: parsed.text,
      parserPageCount: parsed.pageCount,
      condition: parsed.condition,
      jobDescription,
      targetRole,
    });
  } catch (error) {
    observation.errors.push(`Repeat analysis threw: ${String(error)}`);
  }

  /* 12-13. Persist and generate the private report ------------------------ */
  if (!config.dryRun && observation.leadId) {
    const persisted = await persistAnalysis({
      leadId: observation.leadId,
      lead: {
        name: `[QA] ${config.batchId} ${basename(path)}`.slice(0, 120),
        email: qaEmail(config.batchId, index),
        targetRole,
        source: sourceTag(config.batchId),
      },
      document: {
        filename: basename(path),
        mimeType,
        fileSize: stats.size,
        language: parsed.language,
        extractedText: parsed.text,
        storagePath: null,
      },
      analysis: { jobDescription, targetRole },
      result,
    });

    observation.token = persisted.token;
    observation.analysisId = persisted.analysisId;
    observation.persisted = persisted.persisted;
    observation.reportUrl = reportUrl(persisted.token);

    if (!persisted.persisted) {
      observation.errors.push("The analysis ran but could not be saved.");
    }

    if (persisted.analysisId) {
      await recordReportEvent({
        analysisId: persisted.analysisId,
        leadId: observation.leadId,
        type: "report_created",
        sessionId: null,
      });
    }
    await advanceLeadStatus(observation.leadId, "report_ready");
  }

  /* 14. Verify the report renders ---------------------------------------- */
  if (config.dryRun || !observation.token) {
    // Nothing was stored, so the page's own loaders have nothing to read.
    // The narrative is still built from the in-memory result so every rule
    // that does not need a URL still applies.
    observation.narrative = buildNarrative(result, targetRole);
    observation.documentPreview = buildDocumentPreview(parsed.text, result.comparison);
    observation.comparisonSuppressed = observation.documentPreview === null;
    observation.reportRenderStatus = "skipped";
    observation.reportRenderDetail = "dry run — report was not persisted";
  } else {
    await verifyReportRender(observation, config);
  }

  const recommendedId = observation.narrative?.recommendation.packageId ?? null;
  observation.recommendedPackageId = recommendedId;
  observation.recommendedPackage =
    packages.find((servicePackage) => servicePackage.id === recommendedId) ?? null;

  // Recommendation observability. `policyA` reproduces the production gate so
  // its reason can be reported alongside the choice; `policyD` is the held
  // calibration candidate. Neither is shown to a candidate or stored.
  observation.productionReason = policyA(result).reason;
  const shadow = policyD(result);
  observation.shadowPackageId = shadow.packageId;
  observation.shadowReason = shadow.reason;
  observation.shadowDiffers = shadow.packageId !== recommendedId;

  /* 15. Record what the database actually holds for this lead ------------- */
  if (!config.dryRun && observation.leadId) {
    observation.dbCounts = await countLeadRecords(observation.leadId);
    await readStoredScores(observation);
  }

  observation.durationMs = Date.now() - started;
  return observation;
}

/**
 * Re-derives the report exactly as `/r/[token]` does.
 *
 * This is the render check that matters: it loads through `getReportByToken`
 * (which re-validates the stored breakdown against the schema on the way out),
 * builds the same narrative with the same overrides, and assembles the same
 * document preview from the same extracted text. If any of that returns null
 * or throws, the page would have 404'd or crashed for the candidate.
 *
 * With `--http` it additionally fetches the real URL, which is the only way
 * to catch a failure in the React tree itself.
 */
async function verifyReportRender(
  observation: CaseObservation,
  config: BatchConfig,
): Promise<void> {
  const token = observation.token;
  if (!token) {
    observation.reportRenderStatus = "failed";
    observation.reportRenderDetail = "no token was issued";
    return;
  }

  try {
    const report = await getReportByToken(token);
    if (!report) {
      observation.reportRenderStatus = "failed";
      observation.reportRenderDetail =
        "getReportByToken returned null — the page would 404 (stored breakdown missing or schema-invalid)";
      return;
    }
    if (report.revoked || report.expired) {
      observation.reportRenderStatus = "failed";
      observation.reportRenderDetail = "report is revoked or expired immediately after creation";
      return;
    }

    observation.storedOverallScore = report.result.overallScore;
    observation.storedPotentialScore = report.result.potentialScore;

    observation.narrative = applyNarrativeOverrides(
      buildNarrative(report.result, report.targetRole),
      report.overrides,
    );

    const extractedText = await getExtractedText(report.analysisId);
    if (extractedText === null) {
      observation.analysisWarnings.push(
        "extracted text could not be read back — the document view would be empty",
      );
    }
    observation.documentPreview = extractedText
      ? buildDocumentPreview(extractedText, report.result.comparison)
      : null;
    observation.comparisonSuppressed = observation.documentPreview === null;

    observation.reportRenderStatus = "ok";
    observation.reportRenderDetail = "server data path resolved";
  } catch (error) {
    observation.reportRenderStatus = "failed";
    observation.reportRenderDetail = `report assembly threw: ${String(error)}`;
    return;
  }

  if (!config.checkHttp || !observation.reportUrl) return;

  // Optional end-to-end fetch. A dev server may not be running; that is not a
  // failure of the CV, so it downgrades to a warning rather than a FAIL.
  try {
    const response = await fetch(observation.reportUrl, { redirect: "follow" });
    observation.httpStatus = response.status;
    const html = await response.text();
    if (!response.ok) {
      observation.reportRenderStatus = "failed";
      observation.reportRenderDetail = `HTTP ${response.status} from ${observation.reportUrl}`;
      return;
    }
    if (!html.includes(String(observation.result?.overallScore ?? ""))) {
      observation.reportRenderStatus = "failed";
      observation.reportRenderDetail = "rendered HTML does not contain the score";
    }
  } catch (error) {
    observation.analysisWarnings.push(
      `HTTP render check skipped — could not reach ${observation.reportUrl} (${String(error)})`,
    );
  }
}

/**
 * What the database holds for one test lead.
 *
 * The orders / follow-ups / email-events counts are the proof that the
 * harness had no commercial or outbound side effects. They are read rather
 * than assumed.
 */
async function countLeadRecords(leadId: string): Promise<CaseObservation["dbCounts"]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return null;

  const count = async (table: string, column: string, value: string): Promise<number> => {
    const { count: rows } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq(column, value);
    return rows ?? 0;
  };

  const { data: analyses } = await supabase
    .from("analyses")
    .select("id")
    .eq("lead_id", leadId);
  const analysisIds = (analyses ?? []).map((row) => (row as { id: string }).id);

  const countIn = async (table: string): Promise<number> => {
    if (analysisIds.length === 0) return 0;
    const { count: rows } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .in("analysis_id", analysisIds);
    return rows ?? 0;
  };

  return {
    analyses: analysisIds.length,
    cvDocuments: await count("cv_documents", "lead_id", leadId),
    findings: await countIn("findings"),
    improvements: await countIn("generated_improvements"),
    orders: await count("orders", "lead_id", leadId),
    followUps: await count("follow_ups", "lead_id", leadId),
    emailEvents: await countIn("email_events"),
  };
}

/** Reads the denormalised score columns, for consistency check C2. */
async function readStoredScores(observation: CaseObservation): Promise<void> {
  const supabase = tryGetServiceClient();
  if (!supabase || !observation.analysisId) return;

  const { data } = await supabase
    .from("analyses")
    .select("overall_score, potential_score")
    .eq("id", observation.analysisId)
    .maybeSingle<{ overall_score: number; potential_score: number }>();

  if (!data) return;
  // C2 compares the rendered report against these, so overwrite rather than
  // keep the values read back through `getReportByToken` (which reads the
  // JSON blob, not these columns).
  observation.storedOverallScore = data.overall_score;
  observation.storedPotentialScore = data.potential_score;
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

function listCvs(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => SUPPORTED.has(extname(name).toLowerCase()))
    .sort()
    .map((name) => join(dir, name));
}

async function main(): Promise<void> {
  const config = parseArgs(process.argv.slice(2));

  if (!existsSync(config.inputDir) || !statSync(config.inputDir).isDirectory()) {
    console.error(
      `No CV folder at ${config.inputDir}.\n` +
        `Pass one with --dir, e.g. npm run qa:batch -- --dir ./test-cvs`,
    );
    process.exit(1);
  }

  let files = listCvs(config.inputDir);
  if (files.length === 0) {
    console.error(`No .pdf, .docx or .txt files in ${config.inputDir}.`);
    process.exit(1);
  }
  if (config.limit !== null && config.limit > 0) files = files.slice(0, config.limit);

  if (!config.dryRun && !tryGetServiceClient()) {
    console.error(
      "Supabase is not configured, so nothing can be persisted.\n" +
        "Run with --dry-run, or provide NEXT_PUBLIC_SUPABASE_URL and " +
        "SUPABASE_SERVICE_ROLE_KEY via --env-file=.env.local.",
    );
    process.exit(1);
  }

  mkdirSync(config.outputDir, { recursive: true });

  console.log(`\nBatch ${config.batchId}${config.dryRun ? " (dry run)" : ""}`);
  console.log(`  input   ${config.inputDir}`);
  console.log(`  output  ${config.outputDir}`);
  console.log(`  files   ${files.length}`);
  if (!config.dryRun) console.log(`  tag     leads.source = ${sourceTag(config.batchId)}`);
  console.log("");

  // Pricing is database-owned; read once so every case checks against the
  // same configuration rather than racing an admin edit mid-batch.
  const packages = await getServicePackages({ includeUpsells: true });
  if (packages.length === 0 && !config.dryRun) {
    console.warn("  ! service_packages returned nothing — price checks will fail\n");
  }

  const outcomes: CaseOutcome[] = [];
  const seenTokens = new Set<string>();

  for (const [index, path] of files.entries()) {
    const observation = await runCase(path, index, config, packages);

    // R14, batch scope: two CVs must never share a report URL.
    if (observation.token) {
      if (seenTokens.has(observation.token)) {
        observation.errors.push("duplicate report token issued within this batch");
      }
      seenTokens.add(observation.token);
    }

    const flags = [...evaluateRules(observation), ...evaluateConsistency(observation)];
    const outcome: CaseOutcome = { observation, flags, verdict: verdictFor(flags) };
    outcomes.push(outcome);
    printCaseLine(outcome, index, files.length);
  }

  printSummary(outcomes, config);

  const csv = writeCsv(outcomes, config);
  const json = writeJson(outcomes, config);
  const report = writeQaReport(outcomes, config);

  console.log(`\n${"─".repeat(60)}`);
  console.log(`CSV         ${csv}`);
  console.log(`JSON        ${json}`);
  console.log(`QA report   ${report}`);

  if (!config.dryRun) {
    console.log(
      `\nClean up when done:\n  npm run qa:cleanup -- --batch ${config.batchId}`,
    );
  }

  process.exit(outcomes.some((outcome) => outcome.verdict === "FAIL") ? 1 : 0);
}

void main();
