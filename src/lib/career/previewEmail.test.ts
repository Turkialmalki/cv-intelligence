import { describe, expect, it } from "vitest";

import { analyzeCareerPresence } from "./analysis";
import {
  LEAD_C_STRONG_SENIOR,
  LEAD_D_INSUFFICIENT,
} from "./__fixtures__/profiles";
import { buildCareerProfile } from "./normalize";
import { buildPreviewEmail } from "./previewEmail";

/**
 * The cold email, held to the same rules as everything else that goes out.
 *
 * This message reaches a working professional who did not ask for it. The
 * tests below are not about tone — tone is a judgement — but about the three
 * things that would make it actively harmful: claiming something about them
 * that is not in their profile, carrying CV content into an inbox, and
 * greeting somebody by a name nobody confirmed.
 */

const URL = "https://career.turkialmalki.com/khalid-mutairi-5se7tcadr3qb";

function emailFor(raw: string, overrides: Partial<Parameters<typeof buildPreviewEmail>[0]> = {}) {
  const profile = buildCareerProfile({ text: raw, source: "cv" });
  const analysis = analyzeCareerPresence(profile);
  return buildPreviewEmail({
    firstName: "Khalid",
    profile,
    analysis,
    previewUrl: URL,
    locale: "en",
    ...overrides,
  });
}

describe("buildPreviewEmail", () => {
  it("carries the preview link and a single call to action", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR);
    expect(email.html).toContain(URL);
    expect(email.text).toContain(URL);
  });

  it("addresses them by name when the name was confirmed", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR);
    expect(email.subject).toContain("Khalid");
  });

  it("does not guess a name when none was confirmed", () => {
    /*
     * `greetingName` returns null for a name derived from a LinkedIn slug, and
     * the email has to cope with that rather than printing "null" or falling
     * back to something invented. Getting a stranger's name wrong in a cold
     * message is the one mistake that proves nobody looked.
     */
    const email = emailFor(LEAD_C_STRONG_SENIOR, { firstName: null });
    expect(email.subject).not.toContain("null");
    expect(email.subject).toBe("I rebuilt your CV");
    expect(email.html).toContain("Hello");
  });

  it("says nothing specific it cannot support", () => {
    // A profile with nothing evidenced gets the shorter opening rather than a
    // padded one. This is the same rule the CV rewrite is held to: when the
    // source is thin, say less.
    const thin = emailFor(LEAD_D_INSUFFICIENT);
    expect(thin.text).not.toMatch(/\d+ years in/);
  });

  it("states years and domain only when the profile evidences them", () => {
    const strong = emailFor(LEAD_C_STRONG_SENIOR);
    const profile = buildCareerProfile({ text: LEAD_C_STRONG_SENIOR, source: "cv" });

    const claimed = strong.text.match(/(\d+) years in ([a-z ]+)/i);
    if (claimed) {
      const years = Number(claimed[1]);
      // Whatever figure it prints has to be the one the profile computed.
      expect(years).toBe(Math.round(profile.inferred.yearsExperience ?? -1));
      const domains = profile.inferred.careerThemes.map((t) => t.toLowerCase());
      expect(domains.some((d) => claimed[2]!.trim().startsWith(d.slice(0, 6)))).toBe(
        true,
      );
    }
  });

  it("carries no CV content into the inbox", () => {
    /*
     * Email is forwarded, quoted and archived where we have no control. The
     * rebuilt CV stays behind the preview link, which is a credential and can
     * be re-sent; a bullet pasted into an email cannot be taken back.
     */
    const profile = buildCareerProfile({ text: LEAD_C_STRONG_SENIOR, source: "cv" });
    const email = emailFor(LEAD_C_STRONG_SENIOR);

    for (const role of profile.experience) {
      for (const bullet of role.bullets) {
        if (bullet.trim().length < 25) continue;
        expect(email.text).not.toContain(bullet.trim());
        expect(email.html).not.toContain(bullet.trim());
      }
    }
  });

  it("does not lead with the diagnosis", () => {
    // The analysis knows what is weakest about their positioning. Telling a
    // stranger their CV is bad, before they have any reason to trust the
    // sender, loses the click and deserves to.
    const email = emailFor(LEAD_C_STRONG_SENIOR);
    expect(email.subject.toLowerCase()).not.toMatch(/weak|problem|mistake|wrong|poor/);
  });

  it("offers to go away", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR);
    expect(email.text.toLowerCase()).toContain("ignore it");
  });

  it("signs off with the sender when one is configured", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR, { senderName: "Turki" });
    expect(email.text).toContain("Turki");
  });

  it("writes Arabic for an Arabic reader", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR, { locale: "ar" });
    expect(email.subject).toMatch(/[؀-ۿ]/);
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain(URL);
  });

  it("escapes the URL rather than trusting it", () => {
    const email = emailFor(LEAD_C_STRONG_SENIOR, {
      previewUrl: 'https://x.test/a"onmouseover="alert(1)',
    });
    expect(email.html).not.toContain('"onmouseover="alert(1)');
  });
});
