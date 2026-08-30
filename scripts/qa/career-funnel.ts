/**
 * End-to-end funnel check, against the real database.
 *
 * Runs the three synthetic leads through the actual pipeline — acquisition,
 * analysis, intelligence, offer, quality gate, persistence, outreach — then
 * simulates a prospect opening the preview and reaching the offer, and prints
 * what the operator would see. Everything it creates is deleted at the end.
 *
 *   pnpm qa:career
 *
 * This exists because the unit tests prove the logic and prove nothing about
 * the wiring: RLS, the JSON round-trip through Postgres, the token, the
 * event beacon and the funnel counters are all things that can only be wrong
 * against a real database.
 */

import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_B_WEAK_CV,
  LEAD_C_STRONG_SENIOR,
  LEAD_D_INSUFFICIENT,
} from "../../src/lib/career/__fixtures__/profiles";
import { getCareerPipeline } from "../../src/lib/admin/careerPipeline";
import { generateCareerPreview } from "../../src/lib/career/pipeline";
import {
  createOrGetCareerLead,
  getPreviewByToken,
  listCareerEvents,
  recordCareerEvent,
} from "../../src/lib/career/repository";
import { tryGetServiceClient } from "../../src/lib/supabase/admin";

const CASES = [
  {
    slug: "qa-lead-a-strong-weak-positioning",
    label: "Lead A — strong experience, weak positioning",
    text: LEAD_A_STRONG_WEAK_POSITIONING,
    expect: "positioning-led offer",
  },
  {
    slug: "qa-lead-b-weak-cv",
    label: "Lead B — real work described as duties",
    text: LEAD_B_WEAK_CV,
    expect: "full_transformation",
  },
  {
    slug: "qa-lead-c-strong-senior",
    label: "Lead C — strong senior professional",
    text: LEAD_C_STRONG_SENIOR,
    expect: "not a rewrite",
  },
  {
    slug: "qa-lead-d-insufficient",
    label: "Lead D — nothing usable",
    text: LEAD_D_INSUFFICIENT,
    expect: "refused",
  },
] as const;

const createdLeadIds: string[] = [];

async function main() {
  const supabase = tryGetServiceClient();
  if (!supabase) {
    console.error("Supabase is not configured. Run with --env-file=.env.local");
    process.exit(1);
  }

  /*
   * This script writes to whatever database it is pointed at.
   *
   * It creates leads, generates previews and deletes them again, and the
   * environment it is normally run with is the production one. During a
   * single working session a real customer's preview was regenerated four
   * times while this was being run repeatedly; the mechanism was never
   * identified, and until it is, the safe assumption is that running this
   * against live data can modify live data.
   *
   * So it now refuses unless the operator says so explicitly. A QA script is
   * worth far less than one real prospect's record.
   */
  if (process.env.CAREER_QA_ALLOW_WRITES !== "yes") {
    console.error(
      "Refusing to run: this creates and deletes rows in the database it is\n" +
        "pointed at. Set CAREER_QA_ALLOW_WRITES=yes to confirm, and prefer a\n" +
        "staging database over production.",
    );
    process.exit(1);
  }

  const { count } = await supabase
    .from("career_previews")
    .select("id", { count: "exact", head: true });

  console.log(`Previews in this database before the run: ${count ?? "unknown"}`);

  let failures = 0;

  for (const testCase of CASES) {
    console.log(`\n${"─".repeat(72)}\n${testCase.label}`);

    const { leadId } = await createOrGetCareerLead({
      name: testCase.slug,
      email: "",
      linkedinUrl: `https://www.linkedin.com/in/${testCase.slug}`,
      linkedinSlug: testCase.slug,
      targetRole: null,
      localePref: "en",
      source: "linkedin",
      adminNotes: "QA fixture — safe to delete.",
    });
    createdLeadIds.push(leadId);

    const started = Date.now();
    const result = await generateCareerPreview({
      leadId,
      linkedinUrl: `https://www.linkedin.com/in/${testCase.slug}`,
      linkedinSlug: testCase.slug,
      pastedProfileText: testCase.text,
      locale: "en",
      source: "linkedin",
      senderName: "Turki",
    });

    for (const step of result.steps) {
      const mark = step.status === "done" ? "✓" : step.status === "skipped" ? "–" : "✗";
      console.log(`  ${mark} ${step.label}${step.detail ? ` — ${step.detail}` : ""}`);
    }

    if (!result.ok || !result.preview) {
      if (testCase.expect === "refused") {
        console.log(`  → correctly refused: ${result.message}`);
      } else {
        console.error(`  → UNEXPECTED FAILURE: ${result.message}`);
        failures += 1;
      }
      continue;
    }

    if (testCase.expect === "refused") {
      // A preview held for review is also an acceptable refusal: it is not
      // reachable by the prospect either way.
      if (result.preview.status === "ready") {
        console.error("  → UNEXPECTED: published a preview with no material");
        failures += 1;
      } else {
        console.log(`  → correctly held: ${result.preview.status}`);
      }
      continue;
    }

    const preview = result.preview;
    console.log(`  Presence      ${preview.presenceScore}/100`);
    console.log(
      `  Strength/pres ${preview.analysis?.strengthIndex} vs ${preview.analysis?.presentationIndex} (gap ${preview.analysis?.gap})`,
    );
    console.log(`  Offer         ${preview.offer?.primaryOffer ?? "none"} (${Math.round((preview.offer?.confidence ?? 0) * 100)}%)`);
    console.log(`  Quality       ${preview.quality?.status} · ${preview.quality?.passed.length} checks passed`);
    console.log(`  Headline      ${preview.intelligence?.headline.proposed}`);
    console.log(`  Conversion    ${preview.conversionScore}`);
    console.log(`  Took          ${Date.now() - started}ms · AI $${preview.estimatedAiCost.toFixed(4)}`);
    console.log(`  URL           ${result.previewUrl}`);

    for (const issue of preview.quality?.issues ?? []) {
      console.log(`    [${issue.severity}] ${issue.code}: ${issue.message}`);
    }

    // The preview must be reachable by its token — the actual thing the
    // prospect does.
    const fetched = await getPreviewByToken(preview.token);
    if (!fetched || fetched.id !== preview.id) {
      console.error("  → token lookup FAILED");
      failures += 1;
    } else if (!fetched.intelligence || !fetched.analysis || !fetched.offer) {
      console.error("  → stored documents did not survive the JSON round trip");
      failures += 1;
    } else {
      console.log("  ✓ token resolves and every document round-tripped");
    }

    // Simulate the prospect reading it and reaching the offer.
    for (const type of [
      "preview_opened",
      "headline_viewed",
      "transformation_viewed",
      "offer_viewed",
      "pricing_viewed",
    ] as const) {
      await recordCareerEvent({
        previewId: preview.id,
        leadId,
        type,
        sessionId: "qa-session-000001",
      });
    }

    const events = await listCareerEvents(preview.id);
    console.log(`  ✓ ${events.length} events recorded`);

    const message = preview.outreach?.messages.find(
      (entry) => entry.channel === "linkedin_dm",
    );
    if (message) {
      console.log("\n  Outreach:");
      for (const line of message.body.split("\n")) {
        console.log(`    ${line}`);
      }
    }
  }

  // The dashboard the operator actually looks at.
  console.log(`\n${"─".repeat(72)}\nDashboard`);
  const pipeline = await getCareerPipeline();
  console.log(`  Leads              ${pipeline.stats.totalLeads}`);
  console.log(`  Previews generated ${pipeline.stats.previewsGenerated}`);
  console.log(`  Open rate          ${pipeline.stats.openRate}%`);
  console.log(`  Offer CTR          ${pipeline.stats.offerCtr}%`);
  console.log(`  Needs review       ${pipeline.needsReview}`);
  console.log(`  Revenue per lead   ${pipeline.stats.revenuePerLead}`);
  console.log(`  AI cost per lead   $${pipeline.stats.costPerLead.toFixed(4)}`);

  // `--keep` leaves the previews in place so their pages can be opened in a
  // browser. Everything it creates is still deleted by a later plain run.
  if (process.argv.includes("--keep")) {
    console.log("\nLeaving QA leads in place (--keep). Re-run without it to clean up.");
  } else {
    await cleanup();
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nFunnel verified end to end.");
}

async function cleanup() {
  const supabase = tryGetServiceClient();
  if (!supabase || createdLeadIds.length === 0) return;

  // Previews and events cascade from the lead.
  const { error } = await supabase
    .from("leads")
    .delete()
    .in("id", createdLeadIds);

  if (error) {
    console.error("\nCleanup failed; remove these leads by hand:", createdLeadIds);
    return;
  }
  console.log(`\nCleaned up ${createdLeadIds.length} QA leads.`);
}

main().catch(async (error) => {
  console.error(error);
  await cleanup();
  process.exit(1);
});
