import { describe, expect, it } from "vitest";

import {
  LEAD_C_STRONG_SENIOR,
  LEAD_D_INSUFFICIENT,
} from "../__fixtures__/profiles";
import { buildCareerProfile } from "../normalize";
import { rewriteCareerDocument } from "../rewrite";
import { toShowroomFullCV } from "../showroomContract";

import { buildCVDocument } from "./cv";
import { buildFullCVDocument, renderExportText } from "./fullCv";

/**
 * The rebuilt CV, and the line between what is rendered and what is sold.
 *
 * Two properties matter here and neither is about layout:
 *
 *   1. the document is *complete* — every role, every bullet — because the
 *      free preview showing everything is the product decision this feature
 *      exists to implement;
 *   2. nothing in it was invented, and the operator-only fields do not cross
 *      the contract.
 */

const build = (raw: string) => buildCareerProfile({ text: raw, source: "cv" });

async function documentFor(raw: string) {
  const profile = build(raw);
  const rewrite = await rewriteCareerDocument(profile, { deterministicOnly: true });
  return {
    profile,
    rewrite,
    document: buildFullCVDocument(profile, "Senior Operations Leader", rewrite),
  };
}

describe("buildFullCVDocument", () => {
  it("publishes every role, not just the first", async () => {
    const { profile, document } = await documentFor(LEAD_C_STRONG_SENIOR);

    expect(profile.experience.length).toBeGreaterThan(1);
    expect(document.experience.length).toBe(profile.experience.length);
  });

  it("publishes bullets for roles past the first", async () => {
    // The single behavioural difference from `CVDocument`, which withholds
    // exactly this. If it ever regresses, the feature is gone.
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const later = document.experience.slice(1);

    expect(later.some((role) => role.bullets.length > 0)).toBe(true);
  });

  it("never invents a bullet the profile does not have", async () => {
    const { profile, document } = await documentFor(LEAD_C_STRONG_SENIOR);

    const sourceBulletCount = profile.experience.reduce(
      (sum, role) => sum + role.bullets.length,
      0,
    );
    const publishedBulletCount = document.experience.reduce(
      (sum, role) => sum + role.bullets.length,
      0,
    );

    // Fewer is fine — short bullets are excluded from rewriting. More is a
    // fabricated line, and there is no legitimate way to reach it.
    expect(publishedBulletCount).toBeLessThanOrEqual(sourceBulletCount);
  });

  it("keeps every published bullet traceable to the source", async () => {
    const { profile, document } = await documentFor(LEAD_C_STRONG_SENIOR);

    const sourceBullets = new Set(
      profile.experience.flatMap((role) =>
        role.bullets.map((bullet) => bullet.trim()),
      ),
    );

    for (const role of document.experience) {
      for (const bullet of role.bullets) {
        // Either the person's own line verbatim, or a rewrite the gate passed.
        // A published line matching neither would mean the lookup wired a
        // rewrite to the wrong bullet.
        if (bullet.rewritten) continue;
        expect(sourceBullets.has(bullet.text.trim())).toBe(true);
      }
    }
  });

  it("says less rather than more on a thin profile", async () => {
    const thin = await documentFor(LEAD_D_INSUFFICIENT);
    const strong = await documentFor(LEAD_C_STRONG_SENIOR);

    const bullets = (doc: typeof thin.document) =>
      doc.experience.reduce((sum, role) => sum + role.bullets.length, 0);

    expect(bullets(thin.document)).toBeLessThan(bullets(strong.document));
  });

  it("does not put a whole LinkedIn About at the top of the CV", async () => {
    /*
     * Found in the live data, not imagined.
     *
     * One real profile's `about` is 2,786 characters: several paragraphs, an
     * "#OpenToWork" announcement and a run of activity-feed posts. The gated
     * CV artifact has always trimmed to two sentences; the first version of
     * this document did not, and published the lot. A rebuilt CV opening with
     * somebody's feed is the clearest possible signal that no one looked at it.
     */
    const sprawling = `${LEAD_C_STRONG_SENIOR}\n\nAbout\n${"I build payment systems and lead teams. ".repeat(40)}`;
    const { document } = await documentFor(sprawling);

    if (document.summary) {
      expect(document.summary.length).toBeLessThanOrEqual(600);
    }
  });

  it("keeps the summary identical to the gated artifact's", async () => {
    // The two documents disagree about how much of the CV to publish. They
    // must not disagree about how much of the About is a summary.
    const { profile, document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const gated = buildCVDocument(profile, "Senior Operations Leader");

    expect(document.summary).toBe(gated.summary);
  });

  it("carries the grounding verdict with the document", async () => {
    const { document, rewrite } = await documentFor(LEAD_C_STRONG_SENIOR);
    expect(document.grounded).toBe(!rewrite.needsReview);
  });
});

describe("the showroom contract", () => {
  it("withholds the operator-only fields", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const payload = toShowroomFullCV(document);

    // `needsConfirmation` is a note to us about this person's record —
    // "Email address", "Employment dates" — and is not for them to read.
    expect("needsConfirmation" in payload).toBe(false);
    expect("grounded" in payload).toBe(false);
  });

  it("withholds each bullet's provenance", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const payload = toShowroomFullCV(document);

    for (const role of payload.experience) {
      for (const bullet of role.bullets) {
        expect("origin" in bullet).toBe(false);
      }
    }
  });

  it("still carries everything the page draws", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const payload = toShowroomFullCV(document);

    expect(payload.experience.length).toBe(document.experience.length);
    expect(payload.skills).toEqual(document.skills);
    expect(payload.summary).toBe(document.summary);
  });
});

describe("renderExportText", () => {
  /*
   * The paid artefact. These tests exist to pin that it is genuinely a
   * different thing from what the browser receives — a contiguous, paste-ready
   * document — because that difference is the entire commercial argument for
   * rendering the preview in full.
   */
  it("produces one contiguous document", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const text = renderExportText(document);

    expect(text.length).toBeGreaterThan(200);
    expect(text).toMatch(/EXPERIENCE/);
    expect(text.endsWith("\n")).toBe(true);
  });

  it("contains every published bullet", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const text = renderExportText(document);

    for (const role of document.experience) {
      for (const bullet of role.bullets) {
        expect(text).toContain(bullet.text);
      }
    }
  });

  it("carries no watermark or preview marking", async () => {
    // The buyer's file is clean. The watermark belongs to the free render and
    // must never end up in the thing somebody paid for.
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const text = renderExportText(document);

    expect(text.toLowerCase()).not.toContain("preview");
    expect(text.toLowerCase()).not.toContain("unlock");
  });

  it("leaves the operator's confirmation list out of the buyer's file", async () => {
    const { document } = await documentFor(LEAD_C_STRONG_SENIOR);
    const text = renderExportText(document);

    expect(text).not.toContain("Email address");
    expect(text).not.toContain("Phone number");
  });
});
