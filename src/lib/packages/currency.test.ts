import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { formatPrice } from "./client";

/**
 * One currency on the pricing surface, enforced mechanically.
 *
 * `cv_unlock` shipped at 10 USD while every other package on the same page was
 * SAR. Nobody noticed for weeks, because nothing is *wrong* with either string
 * on its own — the bug only exists in the composition, on a page no test
 * rendered. That is the signature of a class of defect that is very cheap to
 * catch with a grep and very expensive to catch by a customer emailing to ask
 * which currency they are being charged in.
 *
 * So this greps. It is deliberately a source scan rather than a render test:
 * a render test proves the components it happens to mount, and the failure
 * mode here is a hardcoded figure in the one template nobody thought to mount.
 *
 * ## What is in scope
 *
 * Everything that can put a price in front of a customer — components, email
 * bodies, exports — plus the migrations that seed the catalogue, which is
 * where the original defect actually lived.
 *
 * ## What is deliberately not
 *
 * `career/ai.ts` holds Anthropic's published per-token rates in USD to
 * estimate what a preview cost us to generate. That is internal cost
 * accounting, is never rendered anywhere, and denominating it in anything but
 * the currency the vendor bills in would make it wrong.
 */

const ROOT = join(__dirname, "..", "..", "..");

/** Customer-facing surfaces, plus the catalogue seeds. */
const SCANNED = [
  join(ROOT, "src", "components"),
  join(ROOT, "src", "lib", "email"),
  join(ROOT, "src", "lib", "packages"),
  join(ROOT, "supabase", "migrations"),
];

const EXTENSIONS = [".ts", ".tsx", ".sql"];

/** Test files describe the rule; they are allowed to name what they forbid. */
const isTestFile = (path: string) =>
  path.endsWith(".test.ts") || path.endsWith(".test.tsx");

/**
 * Comments are prose about pricing, not pricing.
 *
 * 0015 explains at length that it exists because 0012 shipped USD. A scanner
 * that cannot tell an explanation from a price would force every migration to
 * describe its own reason for existing in euphemism, which is a worse codebase
 * than the one this test is trying to protect.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*--.*$/gm, " ")
    .replace(/^\s*\/\/.*$/gm, " ")
    .replace(/^\s*\*.*$/gm, " ");
}

/**
 * Historical seeds that a later migration provably repairs.
 *
 * An applied migration is a record of what was actually run and is not edited
 * after the fact, so 0012's `10, 'USD'` has to stay exactly as it is. What
 * this test can still insist on is that the correction exists — so the
 * exemption names its corrector, and the assertion below re-derives that the
 * corrector really does set SAR for the same package. The exemption cannot
 * outlive the fix it points at.
 */
const SUPERSEDED: Array<{ file: string; correctedBy: string; packageId: string }> = [
  {
    file: "supabase/migrations/0012_cv_unlock_package.sql",
    correctedBy: "supabase/migrations/0015_cv_unlock_sar.sql",
    packageId: "cv_unlock",
  },
];

function sourceFiles(dir: string): string[] {
  let out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out = out.concat(sourceFiles(path));
      continue;
    }
    if (!EXTENSIONS.some((ext) => path.endsWith(ext))) continue;
    if (isTestFile(path)) continue;
    out.push(path);
  }
  return out;
}

/**
 * A currency other than SAR, written where a price is being shown or seeded.
 *
 * Each pattern is anchored to something that only occurs in a price, because
 * the bare symbols are far too common to ban outright: `$` opens every
 * template literal in the codebase and `£`/`€` never appear at all. A symbol
 * immediately followed by a digit is a price; `${amount}` is not.
 */
const FOREIGN_CURRENCY = [
  { label: "dollar amount", re: /\$\s?\d/ },
  { label: "euro amount", re: /€\s?\d/ },
  { label: "sterling amount", re: /£\s?\d/ },
  { label: "quoted currency code", re: /['"`](USD|EUR|GBP|AED|KWD|QAR|BHD)['"`]/ },
  { label: "currency word", re: /\b(dollars?|euros?|USD)\b/i },
];

describe("pricing is SAR-only", () => {
  const files = SCANNED.flatMap(sourceFiles);

  it("scans a non-trivial number of files", () => {
    // Guards the guard: a broken path glob would make every assertion below
    // pass by scanning nothing at all.
    expect(files.length).toBeGreaterThan(20);
  });

  it("has no foreign currency on any customer-facing or catalogue surface", () => {
    const exempt = new Set(SUPERSEDED.map((entry) => entry.file));
    const offences: string[] = [];

    for (const file of files) {
      const relative = file.replace(ROOT + "/", "");
      if (exempt.has(relative)) continue;

      const lines = stripComments(readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, index) => {
        for (const { label, re } of FOREIGN_CURRENCY) {
          if (!re.test(line)) continue;
          offences.push(
            `${relative}:${index + 1} — ${label}: ${line.trim().slice(0, 100)}`,
          );
        }
      });
    }

    expect(offences).toEqual([]);
  });

  it("repairs every superseded currency it exempts", () => {
    for (const { correctedBy, packageId } of SUPERSEDED) {
      const migration = readFileSync(join(ROOT, correctedBy), "utf8");
      const effective = stripComments(migration);

      expect(effective).toMatch(/currency\s*=\s*'SAR'/);
      expect(effective).toMatch(new RegExp(`id\\s*=\\s*'${packageId}'`));
      // The repair must not itself reintroduce what it is repairing.
      expect(effective).not.toMatch(/['"`]USD['"`]/);
    }
  });
});

describe("formatPrice", () => {
  /*
   * The formatter is currency-agnostic on purpose — it renders whatever the
   * database says, which is what keeps the number out of the UI. These cases
   * pin that it renders SAR correctly in both reading directions rather than
   * that it refuses other currencies.
   */
  it("renders SAR in both locales", () => {
    expect(formatPrice(99, "SAR", "en")).toMatch(/99/);
    expect(formatPrice(99, "SAR", "ar")).toMatch(/٩٩|99/);
  });

  it("drops the decimals on a whole number", () => {
    expect(formatPrice(99, "SAR", "en")).not.toMatch(/\.00/);
  });

  it("keeps them on a fractional one", () => {
    expect(formatPrice(99.5, "SAR", "en")).toMatch(/99\.50/);
  });

  it("falls back rather than throwing on a bad currency code", () => {
    expect(formatPrice(99, "NOT_A_CURRENCY", "en")).toBe("99 NOT_A_CURRENCY");
  });
});
