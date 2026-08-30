/**
 * Prints the generated artifacts for each fixture profile.
 *
 * Not a test — a look at what a prospect would actually be shown, which is
 * the only reliable way to catch a generator that is technically correct and
 * commercially useless.
 */
import { buildArtifacts } from "../../src/lib/career/artifacts";
import { analyzeCareerPresence } from "../../src/lib/career/analysis";
import * as fixtures from "../../src/lib/career/__fixtures__/profiles";
import { generateIntelligence } from "../../src/lib/career/intelligence";
import { buildCareerProfile } from "../../src/lib/career/normalize";
import {
  cleanLinkedInPaste,
  extractPastedHeadline,
} from "../../src/lib/career/sources/linkedinPaste";

const cases: Array<[string, string]> = [
  ["A · strong / weak positioning", fixtures.LEAD_A_STRONG_WEAK_POSITIONING],
  ["B · weak CV", fixtures.LEAD_B_WEAK_CV],
  ["C · strong senior", fixtures.LEAD_C_STRONG_SENIOR],
];

for (const [label, text] of cases) {
  // Mirrors the real ingestion path in sources/providers.ts: a raw paste is
  // cleaned before it is normalised. Skipping that step produces garbage.
  const cleaned = cleanLinkedInPaste(text);
  const header = cleaned.looksLikeLinkedIn
    ? extractPastedHeadline(cleaned.text)
    : { name: null, headline: null, location: null };
  const profile = buildCareerProfile({
    text: cleaned.text,
    source: cleaned.looksLikeLinkedIn ? "linkedin_import" : "manual",
    known: {
      name: header.name,
      nameConfirmed: Boolean(header.name),
      headline: header.headline,
      location: header.location,
    },
  });
  const analysis = analyzeCareerPresence(profile);
  const intelligence = generateIntelligence(profile, analysis);
  const artifacts = buildArtifacts(profile, intelligence);

  console.log("\n" + "=".repeat(72));
  console.log(label, "· persona:", artifacts.persona, "· score:", analysis.score);
  console.log("=".repeat(72));

  console.log("\n-- CV --");
  console.log("name:", artifacts.cv.name);
  console.log("headline:", artifacts.cv.headline);
  console.log("summary:", artifacts.cv.summary, `(${artifacts.cv.summarySource})`);
  for (const role of artifacts.cv.experience) {
    console.log(`  ${role.title} · ${role.organization} · ${role.dateText}`);
    for (const bullet of role.bullets) {
      console.log(`    ${bullet.rewritten ? "→" : " "} ${bullet.text}`);
    }
  }
  console.log("  locked roles:", artifacts.cv.lockedExperience.map((r) => r.title));
  console.log("  remaining:", artifacts.cv.remaining);
  console.log("  needsConfirmation:", artifacts.cv.needsConfirmation);

  console.log("\n-- LinkedIn --");
  console.log("initials:", artifacts.linkedin.initials);
  console.log("current: ", artifacts.linkedin.currentHeadline);
  console.log("proposed:", artifacts.linkedin.proposedHeadline);
  console.log("about:   ", artifacts.linkedin.aboutVisible);
  console.log("featured:", artifacts.linkedin.featured);

  console.log("\n-- Portfolio --");
  console.log("roleWords:", artifacts.portfolio.roleWords);
  console.log("tagline:  ", artifacts.portfolio.tagline);
  console.log("sections: ", artifacts.portfolio.sections.map((s) => `${s.label}:${s.count}`));
  console.log("style:    ", artifacts.portfolio.style.layout, artifacts.portfolio.style.accent);

  console.log("\n-- Career map --");
  console.log(artifacts.map.stages.map((s) => s.label).join("  →  "));
  console.log("destination:", artifacts.map.destination, "· span:", artifacts.map.spanYears);
}
