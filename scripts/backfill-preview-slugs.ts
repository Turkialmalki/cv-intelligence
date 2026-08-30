import { createClient } from "@supabase/supabase-js";

import { slugifyName } from "../src/lib/career/slug";
import { generateSlugSuffix } from "../src/lib/tokens";

/**
 * Gives every existing preview a friendly URL.
 *
 * One-time, idempotent, and safe to re-run: it only touches rows whose
 * `slug_suffix` is still null. Previews created after migration 0014 get
 * theirs on insert, so this exists purely for links already in the wild.
 *
 * Existing token URLs are untouched and keep working — the whole point of
 * adding a second credential rather than replacing the first.
 *
 *   npx tsx --env-file=.env.local scripts/backfill-preview-slugs.ts
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n" +
      "Run with: npx tsx --env-file=.env.local scripts/backfill-preview-slugs.ts",
  );
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

interface Row {
  id: string;
  profile: { identity?: { name?: string | null; nameConfirmed?: boolean } } | null;
}

async function main() {
  const { data, error } = await supabase
    .from("career_previews")
    .select("id, profile")
    .is("slug_suffix", null);

  if (error) {
    console.error("query failed:", error.message);
    process.exit(1);
  }

  const rows = (data ?? []) as Row[];
  if (rows.length === 0) {
    console.log("Nothing to backfill — every preview already has a slug.");
    return;
  }

  let done = 0;
  for (const row of rows) {
    // Same rule as the live path: never an unconfirmed name in a URL.
    const identity = row.profile?.identity;
    const name = identity?.nameConfirmed ? (identity.name ?? null) : null;

    const { error: writeError } = await supabase
      .from("career_previews")
      .update({ slug_suffix: generateSlugSuffix(), slug_name: slugifyName(name) })
      .eq("id", row.id)
      // Belt and braces against a concurrent run: only claim rows still null.
      .is("slug_suffix", null);

    if (writeError) {
      console.error(`  ${row.id.slice(0, 8)}… failed: ${writeError.message}`);
      continue;
    }
    done += 1;
  }

  console.log(`Backfilled ${done} of ${rows.length} preview(s).`);
}

void main();
