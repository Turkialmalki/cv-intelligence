#!/usr/bin/env npx tsx
/**
 * Calibration report for the shadow recommendation policies.
 *
 * Analysis only — reads CVs, runs the production engine, then applies the
 * shadow policies alongside the production one. Writes nothing, sends
 * nothing, and does not touch the database.
 *
 *   npm run qa:shadow -- --dir ./test-cvs
 */

import { readdirSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";

import { analyzeCV } from "../../src/lib/analysis/engine";
import { parseDocument } from "../../src/lib/parsing";
import { buildRecommendation } from "../../src/lib/report/narrative";
import type { AnalysisResult } from "../../src/lib/analysis/schema";

import {
  countByWeight,
  policyA,
  policyB,
  policyC,
  policyD,
  rewriteSignals,
  weightOf,
  type PolicyOutcome,
} from "./shadow";

const LABEL: Record<string, string> = {
  intelligence_review: "Review(99)",
  full_transformation: "Transform(299)",
  career_presence: "Presence(599)",
};

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dirIndex = args.indexOf("--dir");
  const dir = resolve(dirIndex >= 0 ? args[dirIndex + 1] ?? "./test-cvs" : "./test-cvs");

  const files = readdirSync(dir)
    .filter((f) => [".pdf", ".docx", ".txt"].includes(extname(f).toLowerCase()))
    .sort();

  const cases: Array<{
    file: string;
    result: AnalysisResult;
    production: string;
    a: PolicyOutcome;
    b: PolicyOutcome;
    c: PolicyOutcome;
    d: PolicyOutcome;
  }> = [];

  for (const file of files) {
    const parsed = await parseDocument(readFileSync(join(dir, file)), file, "");
    const result = analyzeCV({
      text: parsed.text,
      parserPageCount: parsed.pageCount,
      condition: parsed.condition,
    });
    cases.push({
      file,
      result,
      production: buildRecommendation(result, null).packageId,
      a: policyA(result),
      b: policyB(result),
      c: policyC(result),
      d: policyD(result),
    });
  }

  /* Per-CV table ---------------------------------------------------------- */
  console.log(`\n${"=".repeat(104)}`);
  console.log("PER-CV OUTCOMES");
  console.log("=".repeat(104));
  console.log(
    "  " +
      "file".padEnd(40) +
      "score".padStart(6) +
      "  F/M/Md/O".padEnd(12) +
      "PROD".padEnd(16) +
      "POLICY B".padEnd(16) +
      "POLICY C".padEnd(16) +
      "POLICY D",
  );
  console.log("  " + "-".repeat(100));

  for (const entry of [...cases].sort((x, y) => y.result.overallScore - x.result.overallScore)) {
    const w = countByWeight(entry.result);
    console.log(
      "  " +
        entry.file.slice(0, 39).padEnd(40) +
        String(entry.result.overallScore).padStart(6) +
        `  ${w.FUNDAMENTAL}/${w.MATERIAL}/${w.MODERATE}/${w.OPTIONAL}`.padEnd(12) +
        (LABEL[entry.production] ?? entry.production).padEnd(16) +
        (LABEL[entry.b.packageId] ?? "").padEnd(16) +
        (LABEL[entry.c.packageId] ?? "").padEnd(16) +
        (LABEL[entry.d.packageId] ?? ""),
    );
  }

  /* Distributions --------------------------------------------------------- */
  const dist = (pick: (c: (typeof cases)[number]) => string) => {
    const counts = new Map<string, number>();
    for (const entry of cases) {
      const key = pick(entry);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([k, v]) => `${LABEL[k] ?? k}=${v}`)
      .join("  ");
  };

  console.log(`\n${"=".repeat(104)}`);
  console.log("DISTRIBUTIONS");
  console.log("=".repeat(104));
  console.log(`  Production : ${dist((c) => c.production)}`);
  console.log(`  Policy A   : ${dist((c) => c.a.packageId)}   (reproduces production)`);
  console.log(`  Policy B   : ${dist((c) => c.b.packageId)}`);
  console.log(`  Policy C   : ${dist((c) => c.c.packageId)}`);
  console.log(`  Policy D   : ${dist((c) => c.d.packageId)}`);

  /* Movers ---------------------------------------------------------------- */
  for (const [name, pick] of [
    ["POLICY B", (c: (typeof cases)[number]) => c.b],
    ["POLICY C", (c: (typeof cases)[number]) => c.c],
    ["POLICY D", (c: (typeof cases)[number]) => c.d],
  ] as const) {
    const movers = cases.filter((c) => pick(c).packageId !== c.production);
    console.log(`\n${"=".repeat(104)}`);
    console.log(`${name} — ${movers.length} CV(s) change recommendation`);
    console.log("=".repeat(104));
    for (const entry of movers) {
      const outcome = pick(entry);
      const signals = rewriteSignals(entry.result);
      const w = countByWeight(entry.result);
      console.log(`\n  ${entry.file}`);
      console.log(
        `    ${LABEL[entry.production]} -> ${LABEL[outcome.packageId]}  (score ${entry.result.overallScore})`,
      );
      console.log(`    why: ${outcome.reason}`);
      console.log(
        `    weights: FUNDAMENTAL=${w.FUNDAMENTAL} MATERIAL=${w.MATERIAL} MODERATE=${w.MODERATE} OPTIONAL=${w.OPTIONAL}`,
      );
      console.log(
        `    signals: structural=${signals.structural} contentGap=${signals.contentGap} ` +
          `proseRewrite=${signals.proseRewrite} weakPositioning=${signals.weakPositioning}`,
      );
      const notable = entry.result.findings
        .filter((f) => f.severity !== "positive")
        .filter((f) => weightOf(f) === "FUNDAMENTAL" || weightOf(f) === "MATERIAL");
      console.log(
        `    fundamental/material findings: ${
          notable.length > 0 ? notable.map((f) => `${f.id}[${weightOf(f)}]`).join(", ") : "none"
        }`,
      );
    }
  }
}

void main();
