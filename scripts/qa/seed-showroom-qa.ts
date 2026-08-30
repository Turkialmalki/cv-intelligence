/**
 * Two persistent QA prospects, for testing the live showroom.
 *
 * `qa:career` proves the funnel and then deletes everything, which is right
 * for a regression check and useless for looking at the page. This creates
 * two previews that stay, so a launch can be smoke-tested against real URLs
 * without opening a real person's private page to do it.
 *
 * The profiles are the synthetic fixtures — invented people. Nothing here
 * touches a real lead, which matters because the thing being tested is a page
 * built out of somebody's professional history.
 *
 * Deliberately two materially different careers: a technology profile and a
 * senior executive one. They exercise different personas, different palettes,
 * different graphics and a different set of tiles, which is the only way to
 * catch a layout that happens to work for one shape of profile.
 *
 *   npx tsx --env-file=.env.local scripts/qa/seed-showroom-qa.ts
 *   npx tsx --env-file=.env.local scripts/qa/seed-showroom-qa.ts --cleanup
 */

import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_C_STRONG_SENIOR,
} from "../../src/lib/career/__fixtures__/profiles";
import { generateCareerPreview } from "../../src/lib/career/pipeline";
import { previewUrlFor } from "../../src/lib/career/previewUrl";
import {
  createOrGetCareerLead,
  getLatestPreviewForLead,
  setPreviewStatus,
} from "../../src/lib/career/repository";
import { tryGetServiceClient } from "../../src/lib/supabase/admin";

const CASES = [
  {
    slug: "qa-showroom-tech",
    label: "Technology profile",
    text: LEAD_A_STRONG_WEAK_POSITIONING,
    locale: "en" as const,
  },
  {
    slug: "qa-showroom-exec",
    label: "Senior executive profile",
    text: LEAD_C_STRONG_SENIOR,
    locale: "en" as const,
  },
];

const NOTE = "QA showroom fixture — synthetic person, safe to delete.";

async function cleanup() {
  const supabase = tryGetServiceClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  // Previews and events cascade from the lead.
  const { data, error } = await supabase
    .from("leads")
    .delete()
    .in(
      "linkedin_slug",
      CASES.map((entry) => entry.slug),
    )
    .select("id");

  if (error) throw error;
  console.log(`Removed ${data?.length ?? 0} QA lead(s).`);
}

async function seed() {
  for (const testCase of CASES) {
    const { leadId } = await createOrGetCareerLead({
      name: testCase.slug,
      email: "",
      linkedinUrl: `https://www.linkedin.com/in/${testCase.slug}`,
      linkedinSlug: testCase.slug,
      targetRole: null,
      localePref: testCase.locale,
      source: "linkedin",
      adminNotes: NOTE,
    });

    const result = await generateCareerPreview({
      leadId,
      linkedinUrl: `https://www.linkedin.com/in/${testCase.slug}`,
      linkedinSlug: testCase.slug,
      pastedProfileText: testCase.text,
      locale: testCase.locale,
      source: "linkedin",
      senderName: "Turki",
    });

    const preview = result.preview ?? (await getLatestPreviewForLead(leadId));
    if (!preview) {
      console.error(`✗ ${testCase.label}: no preview — ${result.message}`);
      continue;
    }

    /*
     * Published without the operator's usual review step.
     *
     * The quality gate can hold a synthetic fixture back for a reason that is
     * real but irrelevant here (an invented profile has no verifiable
     * employer), and a preview stuck in `needs_review` renders the
     * unavailable page — which would make every QA check below vacuous.
     */
    if (preview.status !== "ready") {
      await setPreviewStatus(preview.id, "ready");
    }

    const refreshed = await getLatestPreviewForLead(leadId);
    if (!refreshed) continue;

    console.log(`\n${testCase.label}`);
    console.log(`  friendly : ${previewUrlFor(refreshed)}`);
    console.log(`  token    : /career/${refreshed.token}`);
    console.log(`  status   : ${refreshed.status}`);
  }
}

async function main() {
  if (process.argv.includes("--cleanup")) {
    await cleanup();
    return;
  }
  await seed();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
