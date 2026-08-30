#!/usr/bin/env npx tsx
/**
 * Removes the records created by one QA batch — and nothing else.
 *
 *   npm run qa:cleanup -- --batch qa_20260824_1530          # show the plan
 *   npm run qa:cleanup -- --batch qa_20260824_1530 --yes    # delete
 *   npm run qa:cleanup -- --list                            # every QA batch
 *   npm run qa:cleanup -- --all-qa --yes                    # every QA batch
 *
 * Safety, in order of application:
 *
 *   1. Selection is by `leads.source = 'qa_test:<batchId>'` and nothing else.
 *      A production lead is created with source 'web' or 'linkedin' and can
 *      never match this prefix.
 *   2. Every selected row is re-checked individually before anything is
 *      deleted: it must carry the tag *and* an `@qa.invalid` address. One row
 *      failing either test aborts the whole run without a single delete.
 *   3. A lead with an order attached aborts the run. The harness never creates
 *      orders, so one existing means the lead is not what this script thinks.
 *   4. Nothing happens at all without `--yes`. The default is a dry plan.
 *
 * Deleting a lead cascades to its cv_documents, analyses, findings,
 * generated_improvements, report_events and follow_ups, so leads are the only
 * table this script touches.
 */

import { tryGetServiceClient } from "../../src/lib/supabase/admin";
import { QA_SOURCE_PREFIX, sourceTag } from "./types";

interface LeadRow {
  id: string;
  name: string;
  email: string;
  source: string;
  status: string;
  created_at: string;
}

function flagValue(args: string[], name: string): string | null {
  const index = args.indexOf(name);
  if (index < 0) return null;
  return args[index + 1] ?? null;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const batchId = flagValue(args, "--batch");
  const all = args.includes("--all-qa");
  const list = args.includes("--list");
  const confirmed = args.includes("--yes");

  const supabase = tryGetServiceClient();
  if (!supabase) {
    console.error(
      "Supabase is not configured. Run with --env-file=.env.local.",
    );
    process.exit(1);
  }

  /* --list: what QA batches exist ---------------------------------------- */
  if (list) {
    const { data, error } = await supabase
      .from("leads")
      .select("source, created_at")
      .like("source", `${QA_SOURCE_PREFIX}%`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Could not list QA batches:", error.message);
      process.exit(1);
    }

    const batches = new Map<string, { count: number; latest: string }>();
    for (const row of (data ?? []) as Array<{ source: string; created_at: string }>) {
      const existing = batches.get(row.source);
      batches.set(row.source, {
        count: (existing?.count ?? 0) + 1,
        latest: existing?.latest ?? row.created_at,
      });
    }

    if (batches.size === 0) {
      console.log("No QA test batches in the database.");
      return;
    }

    console.log(`\n${batches.size} QA batch(es):\n`);
    for (const [source, info] of batches) {
      console.log(
        `  ${source.replace(QA_SOURCE_PREFIX, "").padEnd(20)} ` +
          `${String(info.count).padStart(3)} lead(s)   last ${info.latest}`,
      );
    }
    console.log(`\nRemove one:  npm run qa:cleanup -- --batch <id> --yes`);
    return;
  }

  if (!batchId && !all) {
    console.error(
      "Nothing selected. Pass --batch <qa_YYYYMMDD_HHMM>, or --all-qa, or --list.",
    );
    process.exit(1);
  }

  /* Select ---------------------------------------------------------------- */
  const query = supabase.from("leads").select("id, name, email, source, status, created_at");
  const { data, error } = batchId
    ? await query.eq("source", sourceTag(batchId))
    : await query.like("source", `${QA_SOURCE_PREFIX}%`);

  if (error) {
    console.error("Could not read the leads table:", error.message);
    process.exit(1);
  }

  const leads = (data ?? []) as LeadRow[];
  if (leads.length === 0) {
    console.log(
      batchId
        ? `No leads carry the tag ${sourceTag(batchId)} — nothing to remove.`
        : "No QA test leads found — nothing to remove.",
    );
    return;
  }

  /* Verify every single row before touching anything ---------------------- */
  const rejected = leads.filter(
    (lead) =>
      !lead.source.startsWith(QA_SOURCE_PREFIX) ||
      !lead.email.endsWith("@qa.invalid"),
  );

  if (rejected.length > 0) {
    console.error(
      `\nAborting: ${rejected.length} selected row(s) do not carry both QA markers.\n` +
        `No records were deleted.\n`,
    );
    for (const lead of rejected) {
      console.error(`  ${lead.id}  source=${lead.source}  email=${lead.email}`);
    }
    process.exit(1);
  }

  const ids = leads.map((lead) => lead.id);

  // The harness never creates an order. One here means this lead is not a
  // throwaway, whatever its tag says.
  const { count: orderCount } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .in("lead_id", ids);

  if ((orderCount ?? 0) > 0) {
    console.error(
      `\nAborting: ${orderCount} order(s) are attached to these leads. ` +
        `QA leads never have orders, so this selection is not what it appears to be. ` +
        `No records were deleted.`,
    );
    process.exit(1);
  }

  /* Report the plan ------------------------------------------------------- */
  const cascade = async (table: string, column: string): Promise<number> => {
    const { count } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .in(column, ids);
    return count ?? 0;
  };

  const { data: analyses } = await supabase.from("analyses").select("id").in("lead_id", ids);
  const analysisIds = (analyses ?? []).map((row) => (row as { id: string }).id);

  const cascadeByAnalysis = async (table: string): Promise<number> => {
    if (analysisIds.length === 0) return 0;
    const { count } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .in("analysis_id", analysisIds);
    return count ?? 0;
  };

  console.log(`\n${confirmed ? "Deleting" : "Would delete"} ${leads.length} QA lead(s)`);
  console.log(`  tag           ${batchId ? sourceTag(batchId) : `${QA_SOURCE_PREFIX}*`}`);
  console.log(`  leads         ${leads.length}`);
  console.log(`  cv_documents  ${await cascade("cv_documents", "lead_id")}   (cascade)`);
  console.log(`  analyses      ${analysisIds.length}   (cascade)`);
  console.log(`  findings      ${await cascadeByAnalysis("findings")}   (cascade)`);
  console.log(`  improvements  ${await cascadeByAnalysis("generated_improvements")}   (cascade)`);
  console.log(`  report_events ${await cascade("report_events", "lead_id")}   (cascade)`);
  console.log(`  follow_ups    ${await cascade("follow_ups", "lead_id")}   (cascade)`);
  console.log("");

  for (const lead of leads.slice(0, 20)) {
    console.log(`  ${lead.id}  ${lead.name.slice(0, 52)}`);
  }
  if (leads.length > 20) console.log(`  … and ${leads.length - 20} more`);

  if (!confirmed) {
    console.log(
      `\nNothing was deleted. Re-run with --yes to remove these records.`,
    );
    return;
  }

  /* Delete ---------------------------------------------------------------- */
  // Scoped by id *and* by the tag, so a row that changed underneath us
  // between the check above and this statement is still not deleted.
  const { error: deleteError } = batchId
    ? await supabase.from("leads").delete().in("id", ids).eq("source", sourceTag(batchId))
    : await supabase.from("leads").delete().in("id", ids).like("source", `${QA_SOURCE_PREFIX}%`);

  if (deleteError) {
    console.error("\nDelete failed:", deleteError.message);
    process.exit(1);
  }

  const { count: remaining } = await supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .in("id", ids);

  console.log(
    `\nRemoved ${leads.length - (remaining ?? 0)} lead(s) and everything cascading from them.`,
  );
  if ((remaining ?? 0) > 0) {
    console.error(`${remaining} lead(s) could not be removed.`);
    process.exit(1);
  }
}

void main();
