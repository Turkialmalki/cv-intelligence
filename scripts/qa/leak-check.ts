/**
 * Proves that what the page withholds is absent, not merely hidden.
 *
 * A paywall implemented with CSS is not a paywall: blurred text is still in
 * the DOM, the React props, the RSC payload and the network tab, and anybody
 * who has ever opened devtools can read it. So this takes the withheld
 * material straight out of the database and greps for it in everything the
 * browser actually receives: the server-rendered HTML, the RSC flight payload,
 * and the JS chunks the page loads.
 *
 * ## The boundary this guards moved, and that is the point
 *
 * It used to be that the *rewriting of every role past the first* was the paid
 * artefact and was never serialised. That is no longer true, on purpose: the
 * showroom now renders the person's whole rebuilt CV, because somebody who
 * watches their own CV become better has a reason to buy that a locked box
 * never gave them. What is sold is **extraction** — the export endpoint, which
 * checks settled orders before it produces a byte.
 *
 * A check written against the old boundary would now be worse than useless.
 * Every CV bullet is legitimately published, so it would find nothing, report
 * a pass, and quietly stop testing anything. Two changes keep it honest:
 *
 *   1. the published set explicitly includes the full rebuilt CV, so a real
 *      leak is not masked by a flood of expected matches;
 *   2. the withheld set is rebuilt around what is *still* server-only — the
 *      evidence corpus, the operator's confirmation list, the quality gate's
 *      findings and the rewrite's refusal reasons — and the run FAILS rather
 *      than passes if that set ever empties out.
 *
 * The third guarantee, that an unpaid request cannot reach the export, is not
 * testable from here because it is not about serialisation. It lives in
 * `entitlement.test.ts` and in the 402 assertion in `export-gate.ts`.
 *
 *   npx tsx --env-file=.env.local scripts/qa/leak-check.ts <baseUrl> <slug...>
 */

import { buildArtifacts } from "../../src/lib/career/artifacts";
import { buildFullCVDocument } from "../../src/lib/career/artifacts/fullCv";
import { generateIntelligence, sanitizeIntelligence } from "../../src/lib/career/intelligence";
import { getPreviewBySlugSuffix } from "../../src/lib/career/repository";
import { rewriteCareerDocument } from "../../src/lib/career/rewrite";
import {
  toShowroomFullCV,
  toShowroomIntelligence,
} from "../../src/lib/career/showroomContract";
import { buildHeroCopy, buildPersonalNote } from "../../src/lib/career/note";
import { greetingName } from "../../src/lib/career/profile";
import { parseSlug } from "../../src/lib/career/slug";
import { themeLabel } from "../../src/lib/career/themes";

const baseUrl = process.argv[2];
const slugs = process.argv.slice(3);

if (!baseUrl || slugs.length === 0) {
  console.error("usage: leak-check.ts <baseUrl> <slug...>");
  process.exit(1);
}

/** A phrase long enough that a coincidental match is not plausible. */
function fingerprints(text: string): string[] {
  const words = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length < 4) return [];

  const out: string[] = [];
  for (let start = 0; start + 5 <= words.length; start += 5) {
    out.push(words.slice(start, start + 5).join(" "));
  }
  return out;
}

function normalise(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ");
}

async function fetchAll(url: string): Promise<{ label: string; body: string }[]> {
  const out: { label: string; body: string }[] = [];

  const html = await fetch(url, { redirect: "follow" });
  const htmlBody = await html.text();
  out.push({ label: "server HTML + inlined RSC payload", body: htmlBody });

  // The flight response the router fetches on a soft navigation. A different
  // serialisation of the same tree, and the one people forget to check.
  const rsc = await fetch(url, {
    headers: { RSC: "1" },
    redirect: "follow",
  });
  out.push({ label: "RSC flight payload", body: await rsc.text() });

  // Every JS chunk the document pulls in — where a bundled constant would sit.
  const chunks = [...htmlBody.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map(
    (match) => match[1]!,
  );
  for (const chunk of [...new Set(chunks)].slice(0, 40)) {
    const response = await fetch(new URL(chunk, url).toString());
    out.push({ label: `chunk ${chunk.slice(-24)}`, body: await response.text() });
  }

  return out;
}

async function main() {
  let failures = 0;

  for (const slug of slugs) {
    const parsed = parseSlug(slug);
    if (!parsed) {
      console.error(`✗ ${slug}: not a valid slug`);
      failures += 1;
      continue;
    }

    const preview = await getPreviewBySlugSuffix(parsed.suffix);
    if (!preview?.profile || !preview.analysis || !preview.intelligence) {
      console.error(`✗ ${slug}: preview not found or incomplete`);
      failures += 1;
      continue;
    }

    const intelligence = sanitizeIntelligence(
      preview.intelligence,
      preview.profile.identity.name,
    );
    const artifacts = buildArtifacts(
      preview.profile,
      intelligence.headline.proposed.trim()
        ? intelligence
        : sanitizeIntelligence(
            generateIntelligence(preview.profile, preview.analysis),
            preview.profile.identity.name,
          ),
    );

    /*
     * What the page is allowed to publish, read off the payload itself.
     *
     * Not a hand-written list: every string inside the artifacts and inside
     * the narrowed showroom contract is, by definition, something the server
     * decided to send. Collecting them by walking the objects means this
     * check follows the product instead of drifting behind it.
     *
     * This deliberately includes text that is the person's *own* verbatim
     * wording — the "before" half of the transformation, and the one line the
     * LinkedIn concept shows per role. Those are theirs, already on their
     * public profile, and showing them is the argument. What must never
     * appear is anything the page did not choose to publish.
     */
    /*
     * Whole published strings, not windows of them.
     *
     * An earlier version stored fixed five-word windows on both sides and
     * compared them for equality, which flagged the LinkedIn headline against
     * a scoring dimension's evidence: the same words, chopped at different
     * offsets. Keeping the full strings and asking "is this probe a substring
     * of anything we published?" is alignment-independent and exact.
     */
    const allowed: string[] = [];
    const collect = (value: unknown) => {
      if (typeof value === "string") {
        if (value.trim()) allowed.push(normalise(value));
        return;
      }
      if (Array.isArray(value)) {
        value.forEach(collect);
        return;
      }
      if (value && typeof value === "object") {
        Object.values(value).forEach(collect);
      }
    };
    collect(artifacts);
    collect(toShowroomIntelligence(intelligence));

    /*
     * The rebuilt CV, which the page now publishes in full.
     *
     * Built the same way `PreviewScreen` builds it — stored rewrite when there
     * is one, deterministic fallback when there is not — so this reflects what
     * the reader actually receives rather than what an older version withheld.
     *
     * Collected through the contract, not from the document, so that a field
     * the contract strips (`needsConfirmation`, `grounded`, a bullet's
     * `origin`) is NOT added to the published set here and stays testable as
     * withheld below.
     */
    const rewrite =
      preview.rewrite ??
      (await rewriteCareerDocument(preview.profile, { deterministicOnly: true }));
    const fullCvDocument = buildFullCVDocument(
      preview.profile,
      intelligence.headline.proposed,
      rewrite,
    );
    if (fullCvDocument.grounded) {
      collect(toShowroomFullCV(fullCvDocument));
    }
    /*
     * The rest of what `PreviewScreen` sends.
     *
     * The career themes are rendered as the domain tile and the hero chips —
     * visibly, in display type. They only looked suspicious because the RSC
     * payload serialises them adjacently, which happens to reproduce the
     * joined string a scoring dimension kept as its evidence. Same words, both
     * published on purpose.
     */
    collect(preview.profile.inferred.careerThemes);
    collect(preview.profile.inferred.careerThemes.map((t) => themeLabel(t, "ar")));
    collect(buildHeroCopy(preview.profile, preview.analysis, greetingName(preview.profile)));
    collect(buildPersonalNote(preview.profile, preview.analysis, greetingName(preview.profile)));
    collect(preview.profile.identity.currentTitle);

    const isPublishedEarly = (text: string) => {
      const folded = normalise(text);
      return allowed.some((published) => published.includes(folded));
    };

    /*
     * Everything in the source the page chose not to publish.
     *
     * Any bullet still absent from the published set — a bullet too short to
     * be rewritten is legitimately dropped rather than shown, and a document
     * that failed its grounding gate is not published at all, in which case
     * every bullet lands here and this reverts to the original, stricter
     * check.
     */
    const withheld: string[] = [];
    for (const role of preview.profile.experience) {
      for (const bullet of role.bullets) {
        if (isPublishedEarly(bullet)) continue;
        withheld.push(bullet);
      }
    }

    // The evidence quotes the quality gate keeps. Never rendered, and since
    // the contract narrowed, never serialised either.
    const evidenceQuotes = [
      intelligence.strongestAdvantage.evidence,
      intelligence.biggestProblem.evidence,
      intelligence.highestValueOpportunity.evidence,
      ...intelligence.headline.components.map((part) => part.evidence),
      ...preview.analysis.dimensions.map((dimension) => dimension.evidence),
    ].filter((quote): quote is string => Boolean(quote));

    for (const quote of evidenceQuotes) {
      if (isPublishedEarly(quote)) continue;
      withheld.push(quote);
    }

    /*
     * Operator-only material introduced with the full-CV surface.
     *
     * None of this is the person's career; all of it is the machinery's
     * opinion *about* their record, and every item would be worse than useless
     * in front of them:
     *
     *   - `needsConfirmation` is our to-do list about their file ("Email
     *     address", "Employment dates") and reads as an accusation that their
     *     CV is incomplete;
     *   - `reviewReasons` and the per-section refusal details say which lines a
     *     model tried to invent — an admission with no upside;
     *   - the quality report's findings are the internal grade for a document
     *     we chose to publish.
     *
     * The showroom contract strips all of it, which is exactly the kind of
     * claim that is worth only as much as its test.
     */
    for (const entry of fullCvDocument.needsConfirmation) withheld.push(entry);
    for (const reason of rewrite.reviewReasons) withheld.push(reason);
    for (const section of rewrite.sections) {
      for (const issue of section.issues) withheld.push(issue.detail);
    }
    for (const issue of preview.quality?.issues ?? []) {
      withheld.push(issue.message);
    }

    const isPublished = (text: string) =>
      allowed.some((published) => published.includes(text));

    const probes = [
      ...new Set(
        withheld
          .flatMap(fingerprints)
          .map(normalise)
          .filter((print) => !isPublished(print)),
      ),
    ];
    const documents = await fetchAll(`${baseUrl}/${slug}`);

    console.log(`\n${slug}`);
    console.log(
      `  withheld source strings: ${withheld.length}  ·  probes: ${probes.length}  ·  documents scanned: ${documents.length}`,
    );

    /*
     * A check that tests nothing fails.
     *
     * This used to `continue` with a note, which was defensible when the
     * withheld set was "every locked role" and a profile with one role
     * genuinely had nothing to withhold. It is not defensible now. The whole
     * risk of moving the paywall from content to extraction is that the
     * withheld set quietly empties and this script keeps printing a pass over
     * a page that publishes everything — the precise failure mode it was
     * written to catch, arriving through the front door.
     *
     * Every profile has operator-only material: `needsConfirmation` always
     * carries at least "Email address" and "Phone number". Zero probes
     * therefore means the collection above is broken, not that the page is
     * clean.
     */
    if (probes.length === 0) {
      console.error(
        "  ✗ nothing withheld for this profile — the check is vacuous, which is a failure, not a pass",
      );
      failures += 1;
      continue;
    }

    let leaked = 0;
    for (const document of documents) {
      const haystack = normalise(document.body);
      for (const probe of probes) {
        if (haystack.includes(probe)) {
          console.error(`  ✗ LEAK in ${document.label}: "${probe.slice(0, 60)}…"`);
          leaked += 1;
        }
      }
    }

    if (leaked === 0) {
      console.log("  ✓ no withheld content in HTML, RSC payload or JS chunks");
    } else {
      failures += 1;
    }

    // The counts themselves are fine to publish — they are what the offer is
    // made of — but confirm they are counts and not the content.
    console.log(
      `  lock strip claims: ${artifacts.cv.remaining.roles} role(s), ${artifacts.cv.remaining.bullets} line(s)`,
    );
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll leak checks passed.");
}

void main();
