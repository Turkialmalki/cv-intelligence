import { createClient } from "@supabase/supabase-js";

/**
 * Deployment pre-flight: does the live database have everything this build
 * expects?
 *
 * Schema drift between the code and the database is silent and expensive —
 * `getReportByToken` selecting a column that does not exist returns null, so
 * a missing migration shows up as every report 404ing rather than as an
 * error anyone can read. This turns that into one command.
 *
 *   npm run check:db
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n" +
      "Run with: npx tsx --env-file=.env.local scripts/check-schema.ts",
  );
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

/** Every table and column the application actually reads or writes. */
const EXPECTATIONS: Array<{ table: string; columns: string; migration: string }> = [
  { table: "leads", columns: "id, name, email, source", migration: "0001" },
  { table: "cv_documents", columns: "id, extracted_text", migration: "0001" },
  { table: "analyses", columns: "id, public_token, score_breakdown", migration: "0001" },
  { table: "findings", columns: "id, finding_key", migration: "0001" },
  { table: "email_events", columns: "id, event_type", migration: "0001" },
  { table: "payments", columns: "id, provider_reference", migration: "0001" },
  { table: "feedback", columns: "id, rating", migration: "0001" },
  { table: "app_config", columns: "key, value", migration: "0004" },
  {
    table: "leads",
    columns: "status, target_company, locale_pref, do_not_contact, last_contacted_at",
    migration: "0005",
  },
  {
    table: "analyses",
    columns: "view_count, first_viewed_at, sent_at, revoked_at, admin_overrides",
    migration: "0005",
  },
  { table: "report_events", columns: "id, event_type, session_id", migration: "0005" },
  { table: "service_packages", columns: "id, price, currency, is_recommended", migration: "0005" },
  { table: "orders", columns: "id, reference, status, fulfillment_status", migration: "0005" },
  { table: "deliverables", columns: "id, label, external_url", migration: "0005" },
  { table: "follow_ups", columns: "id, kind, status, due_at", migration: "0005" },
  { table: "payments", columns: "order_id", migration: "0005" },
  { table: "leads", columns: "linkedin_slug", migration: "0008" },
  {
    table: "career_previews",
    columns:
      "id, public_token, status, source, profile, analysis, intelligence, offer, outreach, quality, presence_score, conversion_score, view_count, sent_at, revoked_at, ai_provider, estimated_ai_cost, processing_ms",
    migration: "0008",
  },
  {
    table: "career_events",
    columns: "id, preview_id, event_type, session_id",
    migration: "0008",
  },
  { table: "orders", columns: "preview_id", migration: "0008" },
  { table: "career_previews", columns: "slug_suffix, slug_name", migration: "0014" },
  { table: "career_previews", columns: "rewrite", migration: "0017" },
];

async function main() {
  const missing = new Set<string>();

  for (const expectation of EXPECTATIONS) {
    const { error } = await supabase
      .from(expectation.table)
      .select(expectation.columns)
      .limit(1);

    const label = `${expectation.table} (${expectation.migration})`;
    if (error) {
      missing.add(expectation.migration);
      console.log(`  ✗ ${label.padEnd(34)} ${error.message}`);
    } else {
      console.log(`  ✓ ${label}`);
    }
  }

  // Pricing is not schema, but a package with no price cannot be sold, and
  // that is exactly the kind of thing nobody notices until a candidate tries
  // to buy something.
  const { data: packages } = await supabase
    .from("service_packages")
    .select("id, price, currency")
    .eq("active", true);

  if (packages) {
    const unpriced = packages.filter((row) => Number(row.price) <= 0);
    console.log("");
    if (unpriced.length === 0) {
      console.log(`  ✓ all ${packages.length} active packages are priced`);
    } else {
      console.log(
        `  ! ${unpriced.length} package(s) have no price and will render ` +
          `"price on request": ${unpriced.map((row) => row.id).join(", ")}`,
      );
    }

    /*
     * One currency on the pricing surface.
     *
     * `cv_unlock` shipped at 10 USD beside three SAR tiers, and two currencies
     * on one page reads as a bug rather than a decision. `currency.test.ts`
     * catches it in the source; this catches it in the live catalogue, which
     * is where the price actually lives and where somebody editing a row in
     * the Supabase dashboard can reintroduce it without touching the repo.
     */
    const foreign = packages.filter(
      (row) => String(row.currency ?? "SAR").toUpperCase() !== "SAR",
    );
    if (foreign.length === 0) {
      console.log(`  ✓ all ${packages.length} active packages are priced in SAR`);
    } else {
      console.log(
        `  ✗ ${foreign.length} package(s) are not in SAR: ` +
          foreign.map((row) => `${row.id} (${row.currency})`).join(", ") +
          " — apply migration 0015",
      );
    }
  }

  if (missing.size > 0) {
    console.log(
      `\nMigrations not applied: ${[...missing].sort().join(", ")}\n` +
        "Run the matching files in supabase/migrations/ before deploying.",
    );
    process.exit(1);
  }

  console.log("\nSchema matches this build.");
}

void main();
