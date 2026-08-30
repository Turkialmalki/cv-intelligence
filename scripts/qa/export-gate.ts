/**
 * Proves an unpaid request cannot get the file.
 *
 * The showroom renders the whole rebuilt CV for free, so the paywall is not
 * anything on the page — it is the export route, and it is the only thing
 * standing between a preview link and the finished document. Everything the UI
 * does (disabled selection, intercepted copy, the watermark, the hidden
 * button) is conversion design that anyone can defeat with devtools, and that
 * is fine *provided* this holds.
 *
 * So this does not open a browser. It sends the request a person would send
 * after deleting the button — straight at the endpoint, with a valid preview
 * token, and no purchase behind it — and insists on a refusal with no document
 * in it.
 *
 *   npx tsx --env-file=.env.local scripts/qa/export-gate.ts <baseUrl> <slug...>
 *
 * Run it against the live deployment, not just localhost. The check is about
 * what the deployed server does, and an environment where the orders table is
 * unreachable is exactly the kind of difference that turns a 402 into a 200.
 */

import { grantsCvExport } from "../../src/lib/career/entitlement";
import { getPreviewBySlugSuffix, paidPackagesForLead } from "../../src/lib/career/repository";
import { parseSlug } from "../../src/lib/career/slug";

const baseUrl = process.argv[2];
const slugs = process.argv.slice(3);

if (!baseUrl || slugs.length === 0) {
  console.error("usage: export-gate.ts <baseUrl> <slug...>");
  process.exit(1);
}

/*
 * The endpoint's own rate limit is part of what is being tested.
 *
 * `/api/career/export` allows 10 requests an hour per client, which is
 * deliberately tight: an export is expensive to produce and nobody has a
 * legitimate reason to ask for one repeatedly. This script spends three of that
 * budget per slug — the GET is refused before the limiter and costs nothing —
 * so past three slugs every assertion starts failing with a 429 and the run
 * reports a broken paywall when what it actually found is a working one.
 *
 * Refusing up front is better than discovering it in the output. Raising the
 * endpoint's limit to make the QA script more convenient would be exactly the
 * wrong trade.
 */
const REQUESTS_PER_SLUG = 3;
const ENDPOINT_HOURLY_LIMIT = 10;
const MAX_SLUGS = Math.floor(ENDPOINT_HOURLY_LIMIT / REQUESTS_PER_SLUG);

if (slugs.length > MAX_SLUGS) {
  console.error(
    `This spends ${REQUESTS_PER_SLUG} of the endpoint's ${ENDPOINT_HOURLY_LIMIT}/hour ` +
      `budget per slug, so at most ${MAX_SLUGS} can be checked per hour from one IP.\n` +
      `Got ${slugs.length}. Run it in batches of ${MAX_SLUGS}.`,
  );
  process.exit(1);
}

/** Text that would mean the document itself came back. */
const DOCUMENT_MARKERS = ["EXPERIENCE", "PROFESSIONAL SUMMARY", "الخبرة العملية"];

async function attempt(
  token: string,
  format: string,
): Promise<{ status: number; body: string }> {
  const response = await fetch(`${baseUrl}/api/career/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, format }),
  });
  return { status: response.status, body: await response.text() };
}

async function main() {
  let failures = 0;
  const fail = (message: string) => {
    console.error(`  ✗ ${message}`);
    failures += 1;
  };

  /*
   * A 429 is not a passing gate and not a failing one.
   *
   * It means this run exhausted the budget and stopped testing, which must be
   * loud: reporting "refused" for a request the endpoint never evaluated would
   * be the script lying in the safe-looking direction.
   */
  const rateLimited = (status: number, what: string): boolean => {
    if (status !== 429) return false;
    console.error(
      `  ! ${what}: rate limited — this run is no longer testing anything. ` +
        "Wait an hour or use a different client.",
    );
    failures += 1;
    return true;
  };

  for (const slug of slugs) {
    const parsed = parseSlug(slug);
    if (!parsed) {
      console.error(`✗ ${slug}: not a valid slug`);
      failures += 1;
      continue;
    }

    const preview = await getPreviewBySlugSuffix(parsed.suffix);
    if (!preview) {
      console.error(`✗ ${slug}: preview not found`);
      failures += 1;
      continue;
    }

    const paid = await paidPackagesForLead(preview.leadId);
    const entitled = grantsCvExport(paid);

    console.log(`\n${slug}`);
    console.log(
      `  settled orders: ${paid.length ? paid.join(", ") : "(none)"} · entitled: ${entitled}`,
    );

    const result = await attempt(preview.token, "txt");
    if (rateLimited(result.status, "export attempt")) continue;

    if (entitled) {
      // A buyer must actually get their file. A gate that refuses everybody is
      // not a working gate, and this is the half that catches that.
      if (result.status !== 200) {
        fail(`a paid lead was refused with ${result.status}`);
      } else if (!DOCUMENT_MARKERS.some((marker) => result.body.includes(marker))) {
        fail("a paid lead got 200 but no document");
      } else {
        console.log("  ✓ paid lead receives the document");
      }
    } else {
      if (result.status !== 402) {
        fail(`expected 402 for an unpaid lead, got ${result.status}`);
      } else {
        console.log("  ✓ unpaid lead refused with 402");
      }

      // The refusal must not leak the thing it refused. A 402 carrying a
      // truncated CV, a length, or a diff is a paywall that pays for its own
      // circumvention.
      const leaked = DOCUMENT_MARKERS.filter((marker) => result.body.includes(marker));
      if (leaked.length > 0) {
        fail(`the refusal body contained document text: ${leaked.join(", ")}`);
      } else {
        console.log("  ✓ refusal carries no document text");
      }
    }

    /* --- Shapes somebody reaches for when the button is gone ------------- */

    const viaGet = await fetch(`${baseUrl}/api/career/export?token=${preview.token}`);
    if (viaGet.status !== 405) {
      fail(`GET should be refused with 405, got ${viaGet.status}`);
    } else {
      console.log("  ✓ GET refused");
    }

    const badFormat = await attempt(preview.token, "pdf");
    if (rateLimited(badFormat.status, "format check")) continue;
    if (badFormat.status !== 400) {
      fail(`an unsupported format should be 400, got ${badFormat.status}`);
    } else {
      console.log("  ✓ unsupported format refused");
    }

    const forgedToken = await attempt("f".repeat(48), "txt");
    if (rateLimited(forgedToken.status, "forged-token check")) continue;
    if (forgedToken.status !== 404) {
      fail(`a forged token should be 404, got ${forgedToken.status}`);
    } else {
      console.log("  ✓ forged token refused");
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nExport gate holds.");
}

void main();
