/**
 * Applies the SQL in `supabase/migrations/` to the configured database.
 *
 * The repository has always had migration files and no way to run them: they
 * were pasted into the Supabase SQL editor by hand, which is fine at four
 * migrations and is how 0011–0014 landed. It stops being fine when a deploy
 * depends on one — code reaches production before a human remembers to paste
 * SQL, and the gap shows up as every preview 500ing.
 *
 * So this exists, and it is deliberately dull:
 *
 *   - it applies files in filename order, one transaction per file, so a
 *     failure leaves that migration unapplied rather than half-applied;
 *   - it records what it ran in `schema_migrations`, so a second run is a
 *     no-op rather than a repeat;
 *   - it prints the statement it is about to run under `--dry-run`, because
 *     the first thing anybody should do with a tool that writes to production
 *     is watch it not write to production.
 *
 * The aggregate files — `ALL_MIGRATIONS.sql`, `APPLY_SAFE.sql` — are skipped.
 * They are copies of the numbered files kept for pasting into the dashboard,
 * and running them here would apply everything twice.
 *
 *   npx tsx --env-file=.env.local scripts/deploy/apply-migrations.ts --dry-run
 *   npx tsx --env-file=.env.local scripts/deploy/apply-migrations.ts
 *
 * Needs Node 22+ and SUPABASE_DB_URL (the pooler connection string from the
 * Supabase dashboard, under Project Settings → Database).
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { Client } from "pg";

const MIGRATIONS_DIR = join(__dirname, "..", "..", "supabase", "migrations");
const dryRun = process.argv.includes("--dry-run");

const connectionString = process.env.SUPABASE_DB_URL?.replace(/^"|"$/g, "");
if (!connectionString) {
  console.error(
    "SUPABASE_DB_URL is not set.\n" +
      "Run with: npx tsx --env-file=.env.local scripts/deploy/apply-migrations.ts",
  );
  process.exit(1);
}

/** Copies kept for hand-pasting. Applying them here would double-apply. */
const AGGREGATES = new Set(["ALL_MIGRATIONS.sql", "APPLY_SAFE.sql"]);

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .filter((name) => !AGGREGATES.has(name))
    .sort();
}

async function main() {
  const client = new Client({
    connectionString,
    // Supabase's pooler presents a certificate for a different host than the
    // one dialled. The connection is still TLS; this only declines to verify
    // the name, which is the documented way to reach it from a script.
    ssl: { rejectUnauthorized: false },
  });

  await client.connect();

  try {
    await client.query(`
      create table if not exists public.schema_migrations (
        version    text primary key,
        applied_at timestamptz not null default now()
      )
    `);

    const { rows } = await client.query<{ version: string }>(
      "select version from public.schema_migrations",
    );
    const applied = new Set(rows.map((row) => row.version));

    const files = migrationFiles();
    console.log(`${files.length} migration file(s) on disk\n`);

    /*
     * Adopting this runner on a database that predates it.
     *
     * 0001–0014 were applied by hand and are not in the ledger, so a first run
     * would replay them. Most are written to be re-runnable — `if not exists`,
     * `drop constraint if exists` — but "probably safe to replay" is not a
     * reason to replay a migration against a live database, and at least one
     * would do real damage: 0012's seed would reset `cv_unlock` to its
     * defaults, undoing 0015.
     *
     * So the ledger is baselined instead. `--baseline <version>` records every
     * migration up to and including that version as applied, without running
     * a line of it, which is the standard way to introduce a migration tool to
     * an existing schema. Verify with check-schema.ts first — this asserts
     * that the database is already in that state, it does not achieve it.
     *
     *   ... apply-migrations.ts --baseline 0014
     */
    const baselineFlag = process.argv.indexOf("--baseline");
    if (baselineFlag !== -1) {
      const upTo = process.argv[baselineFlag + 1];
      if (!upTo) {
        console.error("--baseline needs a version, e.g. --baseline 0014");
        process.exit(1);
      }

      const toRecord = files
        .map((file) => file.replace(/\.sql$/, ""))
        .filter((version) => version <= `${upTo}￿` && !applied.has(version));

      for (const version of toRecord) {
        if (!dryRun) {
          await client.query(
            "insert into public.schema_migrations (version) values ($1) on conflict do nothing",
            [version],
          );
        }
        applied.add(version);
        console.log(`  = ${version} (baselined, not run)`);
      }
      console.log("");
    }

    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      if (applied.has(version)) {
        console.log(`  · ${version} (already applied)`);
        continue;
      }

      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");

      if (dryRun) {
        const body = sql
          .split("\n")
          .filter((line) => line.trim() && !line.trim().startsWith("--"))
          .join("\n");
        console.log(`  → ${version} WOULD APPLY:\n${body}\n`);
        continue;
      }

      // One transaction per file: a failure leaves that migration unapplied
      // rather than half of it in place.
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query(
          "insert into public.schema_migrations (version) values ($1) on conflict do nothing",
          [version],
        );
        await client.query("commit");
        console.log(`  ✓ ${version}`);
      } catch (error) {
        await client.query("rollback");
        console.error(`  ✗ ${version} failed and was rolled back`);
        throw error;
      }
    }

    console.log(dryRun ? "\nDry run complete." : "\nAll migrations applied.");
  } finally {
    await client.end();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
