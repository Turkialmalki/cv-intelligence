/**
 * Batch reporting: console summary, CSV, JSON and the grouped QA report.
 *
 * The console summary is the thing that gets read every run, so it is kept to
 * one screen. The CSV is for eyeballing a batch in a spreadsheet, the JSON
 * carries everything including rule payloads, and the QA report is the
 * document you actually work through — grouped PASS / REVIEW / FAIL.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type { BatchConfig, CaseOutcome } from "./types";

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

const VERDICT_COLOR = { PASS: c.green, REVIEW: c.yellow, FAIL: c.red } as const;

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/* -------------------------------------------------------------------------- */
/* Console                                                                    */
/* -------------------------------------------------------------------------- */

export function printSummary(outcomes: CaseOutcome[], config: BatchConfig): void {
  const scored = outcomes.filter((outcome) => outcome.observation.result !== null);
  const scores = scored.map((outcome) => outcome.observation.result!.overallScore);
  const potentials = scored.map((outcome) => outcome.observation.result!.potentialScore);
  const deltas = scored.map(
    (outcome) =>
      outcome.observation.result!.potentialScore - outcome.observation.result!.overallScore,
  );

  const byVerdict = (verdict: string) =>
    outcomes.filter((outcome) => outcome.verdict === verdict).length;

  const countBy = <T extends string>(values: T[]): Map<T, number> => {
    const map = new Map<T, number>();
    for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
    return map;
  };

  const languages = countBy(
    scored.map((outcome) => outcome.observation.result!.language),
  );
  const packages = countBy(
    outcomes
      .map((outcome) => outcome.observation.recommendedPackageId)
      .filter((id): id is string => Boolean(id)),
  );

  const PACKAGE_LABELS: Record<string, string> = {
    intelligence_review: "Review",
    full_transformation: "Full Transformation",
    career_presence: "Career Presence",
  };
  const LANGUAGE_LABELS: Record<string, string> = {
    ar: "Arabic",
    en: "English",
    mixed: "Mixed",
    unknown: "Unknown",
  };

  console.log(`\n${c.bold}Batch QA Complete${c.reset}${config.dryRun ? `  ${c.dim}(dry run — nothing was written)${c.reset}` : ""}`);
  console.log(`${c.dim}batch ${config.batchId}${c.reset}\n`);

  console.log(`CVs tested: ${outcomes.length}`);
  console.log(`${c.green}Passed: ${byVerdict("PASS")}${c.reset}`);
  console.log(`${c.yellow}Needs review: ${byVerdict("REVIEW")}${c.reset}`);
  console.log(`${c.red}Failed: ${byVerdict("FAIL")}${c.reset}\n`);

  for (const [language, count] of [...languages].sort((a, b) => b[1] - a[1])) {
    console.log(`${LANGUAGE_LABELS[language] ?? language}: ${count}`);
  }

  if (scored.length > 0) {
    const avgDelta = average(deltas);
    console.log(`\nAvg score: ${average(scores)}`);
    console.log(`Avg potential: ${average(potentials)}`);
    console.log(`Avg delta: ${avgDelta >= 0 ? "+" : ""}${avgDelta}`);
  }

  if (packages.size > 0) {
    console.log("\nRecommended:");
    for (const [id, count] of [...packages].sort((a, b) => b[1] - a[1])) {
      console.log(`${PACKAGE_LABELS[id] ?? id}: ${count}`);
    }
  }

  const diverging = outcomes.filter((o) => o.observation.shadowDiffers);
  if (diverging.length > 0) {
    console.log(
      `\n${c.dim}Shadow Policy D would differ on ${diverging.length}/${outcomes.length} (QA only — not shown to candidates):${c.reset}`,
    );
    for (const { observation } of diverging) {
      console.log(
        `${c.dim}  ${observation.filename.slice(0, 40).padEnd(42)} ` +
          `${observation.recommendedPackageId} -> ${observation.shadowPackageId}  (${observation.shadowReason})${c.reset}`,
      );
    }
  }

  const critical = outcomes.filter((outcome) => outcome.verdict === "FAIL");
  if (critical.length > 0) {
    console.log(`\n${c.red}Critical issues:${c.reset}`);
    for (const outcome of critical) {
      for (const flag of outcome.flags.filter((f) => f.level === "FAIL")) {
        console.log(`- ${outcome.observation.filename}: ${flag.message}`);
      }
    }
  }

  const review = outcomes.filter((outcome) => outcome.verdict === "REVIEW");
  if (review.length > 0) {
    console.log(`\n${c.yellow}Needs review:${c.reset}`);
    for (const outcome of review) {
      const codes = outcome.flags.map((flag) => flag.code).join(", ");
      console.log(`- ${outcome.observation.filename}: ${codes}`);
    }
  }
}

/** One line per CV, printed as each finishes so a long batch is watchable. */
export function printCaseLine(outcome: CaseOutcome, index: number, total: number): void {
  const { observation, verdict, flags } = outcome;
  const result = observation.result;
  const score = result ? String(result.overallScore).padStart(3) : "  -";
  const potential = result ? String(result.potentialScore).padStart(3) : "  -";
  const language = result ? result.language.padEnd(7) : "-      ";
  const color = VERDICT_COLOR[verdict];

  console.log(
    `  ${c.dim}${String(index + 1).padStart(3)}/${total}${c.reset} ` +
      `${color}${verdict.padEnd(6)}${c.reset} ` +
      `${observation.filename.slice(0, 44).padEnd(44)} ` +
      `${score}→${potential}  ${language} ` +
      `${c.dim}${flags.map((flag) => flag.code).join(" ")}${c.reset}`,
  );
}

/* -------------------------------------------------------------------------- */
/* CSV                                                                        */
/* -------------------------------------------------------------------------- */

const CSV_COLUMNS = [
  "filename",
  "verdict",
  "detected_language",
  "candidate_name",
  "target_role",
  "current_score",
  "potential_low",
  "potential_high",
  "score_delta",
  "finding_count",
  "top_finding_1",
  "top_finding_2",
  "top_finding_3",
  "comparison_items",
  "comparison_suppressed",
  "recommended_package",
  "production_reason",
  "shadow_policy_d",
  "shadow_reason",
  "shadow_differs",
  "package_price",
  "parser_warnings",
  "analysis_warnings",
  "report_url",
  "report_render_status",
  "qa_flags",
  "suspicious_behaviour",
] as const;

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function writeCsv(outcomes: CaseOutcome[], config: BatchConfig): string {
  const rows: string[] = [CSV_COLUMNS.join(",")];

  for (const { observation, flags, verdict } of outcomes) {
    const result = observation.result;
    const top = observation.narrative?.headlineFindings ?? [];
    const range = observation.narrative?.potentialRange ?? null;

    rows.push(
      [
        observation.filename,
        verdict,
        result?.language ?? "",
        observation.candidateNameConfident ? observation.candidateName ?? "" : "",
        observation.targetRole ?? "",
        result?.overallScore ?? "",
        range?.low ?? "",
        range?.high ?? "",
        result ? result.potentialScore - result.overallScore : "",
        result?.findings.length ?? "",
        top[0]?.title ?? "",
        top[1]?.title ?? "",
        top[2]?.title ?? "",
        result?.comparison.length ?? "",
        observation.comparisonSuppressed ? "yes" : "no",
        observation.recommendedPackageId ?? "",
        observation.productionReason ?? "",
        observation.shadowPackageId ?? "",
        observation.shadowReason ?? "",
        observation.shadowDiffers ? "yes" : "no",
        observation.recommendedPackage?.price ?? "",
        observation.parserWarnings.join("; "),
        observation.analysisWarnings.join("; "),
        observation.reportUrl ?? "",
        observation.reportRenderStatus,
        flags.map((flag) => flag.code).join("; "),
        flags.map((flag) => flag.message).join(" | "),
      ]
        .map(csvCell)
        .join(","),
    );
  }

  const path = join(config.outputDir, `${config.batchId}.csv`);
  writeFileSync(path, rows.join("\n") + "\n", "utf-8");
  return path;
}

/* -------------------------------------------------------------------------- */
/* JSON                                                                       */
/* -------------------------------------------------------------------------- */

export function writeJson(outcomes: CaseOutcome[], config: BatchConfig): string {
  const payload = {
    batchId: config.batchId,
    generatedAt: new Date().toISOString(),
    config: {
      inputDir: config.inputDir,
      dryRun: config.dryRun,
      targetRole: config.targetRole,
      checkHttp: config.checkHttp,
    },
    totals: {
      tested: outcomes.length,
      passed: outcomes.filter((o) => o.verdict === "PASS").length,
      review: outcomes.filter((o) => o.verdict === "REVIEW").length,
      failed: outcomes.filter((o) => o.verdict === "FAIL").length,
    },
    cases: outcomes.map(({ observation, flags, verdict }) => ({
      verdict,
      filename: observation.filename,
      path: observation.path,
      sizeBytes: observation.sizeBytes,
      format: observation.format,
      detectedLanguage: observation.result?.language ?? null,
      candidateName: observation.candidateName,
      candidateNameConfident: observation.candidateNameConfident,
      targetRole: observation.targetRole,
      currentScore: observation.result?.overallScore ?? null,
      potentialScore: observation.result?.potentialScore ?? null,
      potentialBand: observation.narrative?.potentialRange ?? null,
      scoreDelta: observation.result
        ? observation.result.potentialScore - observation.result.overallScore
        : null,
      classification: observation.result?.classification ?? null,
      condition: observation.condition,
      pageCount: observation.pageCount,
      characters: observation.characters,
      findingCount: observation.result?.findings.length ?? 0,
      topFindings: (observation.narrative?.headlineFindings ?? []).map((finding) => ({
        rank: finding.rank,
        title: finding.title,
        severity: finding.severity,
        category: finding.category,
      })),
      comparisonItems: observation.result?.comparison.length ?? 0,
      comparisonSuppressed: observation.comparisonSuppressed,
      positioning: observation.narrative?.positioning ?? null,
      recommendedPackage: observation.recommendedPackageId,
      productionReason: observation.productionReason,
      shadowPolicyD: {
        packageId: observation.shadowPackageId,
        reason: observation.shadowReason,
        differsFromProduction: observation.shadowDiffers,
      },
      packagePrice: observation.recommendedPackage
        ? {
            price: observation.recommendedPackage.price,
            currency: observation.recommendedPackage.currency,
          }
        : null,
      parserWarnings: observation.parserWarnings,
      analysisWarnings: observation.analysisWarnings,
      errors: observation.errors,
      reportUrl: observation.reportUrl,
      reportRenderStatus: observation.reportRenderStatus,
      reportRenderDetail: observation.reportRenderDetail,
      httpStatus: observation.httpStatus,
      leadId: observation.leadId,
      analysisId: observation.analysisId,
      token: observation.token,
      persisted: observation.persisted,
      dbCounts: observation.dbCounts,
      storedOverallScore: observation.storedOverallScore,
      durationMs: observation.durationMs,
      flags,
    })),
  };

  const path = join(config.outputDir, `${config.batchId}.json`);
  writeFileSync(path, JSON.stringify(payload, null, 2), "utf-8");
  return path;
}

/* -------------------------------------------------------------------------- */
/* QA report                                                                  */
/* -------------------------------------------------------------------------- */

export function writeQaReport(outcomes: CaseOutcome[], config: BatchConfig): string {
  const lines: string[] = [];
  const group = (verdict: string) => outcomes.filter((o) => o.verdict === verdict);

  lines.push(`# QA report — ${config.batchId}`);
  lines.push("");
  lines.push(`Generated ${new Date().toISOString()}`);
  lines.push(`Input: \`${config.inputDir}\``);
  lines.push(`Mode: ${config.dryRun ? "dry run (no database writes)" : "live (tagged test records)"}`);
  lines.push("");
  lines.push(
    `**${outcomes.length} tested** — ${group("PASS").length} pass, ` +
      `${group("REVIEW").length} review, ${group("FAIL").length} fail.`,
  );
  lines.push("");

  for (const verdict of ["FAIL", "REVIEW", "PASS"] as const) {
    const section = group(verdict);
    lines.push(`## ${verdict} (${section.length})`);
    lines.push("");

    if (section.length === 0) {
      lines.push("_None._");
      lines.push("");
      continue;
    }

    for (const { observation, flags } of section) {
      const result = observation.result;
      lines.push(`### ${observation.filename}`);
      lines.push("");
      lines.push(
        `- Language: ${result?.language ?? "-"} · Condition: ${observation.condition} · ` +
          `${observation.format ?? "?"} · ${observation.pageCount ?? "?"} page(s) · ${observation.characters} chars`,
      );
      if (result) {
        const band = observation.narrative?.potentialRange;
        lines.push(
          `- Score: **${result.overallScore}** → potential ${result.potentialScore}` +
            (band ? ` (band ${band.low}–${band.high})` : "") +
            ` · delta +${result.potentialScore - result.overallScore}`,
        );
        lines.push(
          `- Findings: ${result.findings.length} · Comparison items: ${result.comparison.length}` +
            (observation.comparisonSuppressed ? " (document view suppressed)" : ""),
        );
        lines.push(
          `- Shadow Policy D: ${observation.shadowPackageId ?? "-"}` +
            (observation.shadowDiffers ? ` _(differs — ${observation.shadowReason})_` : " _(agrees)_"),
        );
        lines.push(
          `- Recommended: ${observation.recommendedPackageId ?? "-"}` +
            (observation.recommendedPackage
              ? ` (${observation.recommendedPackage.price ?? "on request"} ${observation.recommendedPackage.currency})`
              : ""),
        );
      }
      if (observation.candidateName) {
        lines.push(
          `- Candidate: ${observation.candidateName}` +
            (observation.candidateNameConfident ? "" : " _(low confidence — not shown on the report)_"),
        );
      }
      if (observation.reportUrl) {
        lines.push(`- Report: ${observation.reportUrl} (render: ${observation.reportRenderStatus})`);
      }

      const top = observation.narrative?.headlineFindings ?? [];
      if (top.length > 0) {
        lines.push(`- Top findings:`);
        for (const finding of top) {
          lines.push(`  ${finding.rank}. ${finding.title} _(${finding.severity})_`);
        }
      }

      if (observation.parserWarnings.length > 0) {
        lines.push(`- Parser warnings: ${observation.parserWarnings.join("; ")}`);
      }
      if (observation.analysisWarnings.length > 0) {
        lines.push(`- Analysis warnings: ${observation.analysisWarnings.join("; ")}`);
      }

      if (flags.length > 0) {
        lines.push("");
        lines.push("| Rule | Level | Detail |");
        lines.push("| --- | --- | --- |");
        for (const flag of flags) {
          lines.push(`| \`${flag.code}\` | ${flag.level} | ${flag.message.replace(/\|/g, "\\|")} |`);
        }
      }
      lines.push("");
    }
  }

  const path = join(config.outputDir, `${config.batchId}-qa-report.md`);
  writeFileSync(path, lines.join("\n"), "utf-8");
  return path;
}
