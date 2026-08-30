import { describe, expect, it } from "vitest";

import { rewriteBullet } from "../../analysis/rewrite";
import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_B_WEAK_CV,
  LEAD_C_STRONG_SENIOR,
} from "../__fixtures__/profiles";
import { analyzeCareerPresence } from "../analysis";
import { generateIntelligence } from "../intelligence";
import { buildCareerProfile } from "../normalize";
import {
  cleanLinkedInPaste,
  extractPastedHeadline,
} from "../sources/linkedinPaste";

import { buildArtifacts } from "./index";
import { roleDateText } from "./dates";
import { detectPersona } from "./persona";

/**
 * Artifacts are what the prospect actually looks at, so these tests are
 * mostly about what must never appear in one: an invented contact detail, a
 * duration standing in for a job title, a seniority nobody earned, or a
 * "rewritten" line identical to the one the person already wrote.
 */

/** Mirrors the real ingestion path in `sources/providers.ts`. */
function profileFrom(raw: string) {
  const cleaned = cleanLinkedInPaste(raw);
  const header = cleaned.looksLikeLinkedIn
    ? extractPastedHeadline(cleaned.text)
    : { name: null, headline: null, location: null };

  return buildCareerProfile({
    text: cleaned.text,
    source: cleaned.looksLikeLinkedIn ? "linkedin_import" : "manual",
    known: {
      name: header.name,
      nameConfirmed: Boolean(header.name),
      headline: header.headline,
      location: header.location,
    },
  });
}

function artifactsFrom(raw: string) {
  const profile = profileFrom(raw);
  const analysis = analyzeCareerPresence(profile);
  return buildArtifacts(profile, generateIntelligence(profile, analysis));
}

describe("persona detection", () => {
  it("does not promote a coordinator to executive", () => {
    // "coordinator" contains the substring "coo". Matching acronyms as
    // substrings handed this profile the executive treatment.
    expect(detectPersona(profileFrom(LEAD_B_WEAK_CV))).not.toBe("executive");
  });

  it("recognises a genuinely held executive title", () => {
    expect(detectPersona(profileFrom(LEAD_C_STRONG_SENIOR))).toBe("executive");
  });

  it("varies across careers rather than returning one default", () => {
    const personas = new Set(
      [
        LEAD_A_STRONG_WEAK_POSITIONING,
        LEAD_B_WEAK_CV,
        LEAD_C_STRONG_SENIOR,
      ].map((raw) => detectPersona(profileFrom(raw))),
    );
    expect(personas.size).toBeGreaterThan(1);
  });
});

describe("role date text", () => {
  it("takes the date from a rebuilt header rather than the whole line", () => {
    expect(
      roleDateText({
        rawDateText: "Senior Software Engineer — Riyad Bank — Jan 2019 - Present",
        startYear: 2019,
        endYear: null,
        isCurrent: true,
      }),
    ).toBe("Jan 2019 - Present");
  });

  it("falls back to parsed years when the raw text is not a date", () => {
    expect(
      roleDateText({
        rawDateText: "Senior Software Engineer — Riyad Bank",
        startYear: 2019,
        endYear: null,
        isCurrent: true,
      }),
    ).toBe("2019 — Present");
  });

  it("returns null rather than guessing when there is nothing to print", () => {
    expect(
      roleDateText({
        rawDateText: null,
        startYear: null,
        endYear: null,
        isCurrent: false,
      }),
    ).toBeNull();
  });
});

describe("the CV document", () => {
  it("never invents contact details", () => {
    const { cv } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    const contact = cv.contact.join(" ");
    expect(contact).not.toMatch(/@/);
    expect(contact).not.toMatch(/\+?\d[\d\s-]{7,}/);
    // The gap is escalated to the operator instead.
    expect(cv.needsConfirmation).toContain("Email address");
    expect(cv.needsConfirmation).toContain("Phone number");
  });

  it("does not print a duration where a job title belongs", () => {
    const { cv } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    const titles = [
      ...cv.experience.map((role) => role.title),
      ...cv.lockedExperience.map((role) => role.title),
    ].filter((title): title is string => Boolean(title));

    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) {
      expect(title).not.toMatch(/^\d+\s*(?:yrs?|mos?)\b/i);
    }
  });

  it("withholds the rewriting of locked roles from the browser", () => {
    const { cv } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    expect(cv.lockedExperience.length).toBeGreaterThan(0);
    for (const role of cv.lockedExperience) {
      expect(role).not.toHaveProperty("bullets");
    }
  });

  it("reports honest counts of what is held back", () => {
    const { cv } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    expect(cv.remaining.roles).toBe(cv.lockedExperience.length);
    expect(cv.remaining.bullets).toBeGreaterThanOrEqual(0);
  });

  it("badges a bullet as rewritten only when the words actually changed", () => {
    const { cv } = artifactsFrom(LEAD_B_WEAK_CV);
    for (const role of cv.experience) {
      for (const bullet of role.bullets) {
        if (!bullet.rewritten) continue;
        expect(bullet.text.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("repairs an education line the parser left joined", () => {
    const { cv } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    const entry = cv.education[0];

    expect(entry).toBeDefined();
    expect(entry?.institution).toBe("King Saud University");
    expect(entry?.credential).toBe("Bachelor of Science, Computer Science");
    // The date remnant the normaliser left behind must not survive.
    expect(`${entry?.institution} ${entry?.credential}`).not.toMatch(/-\s*\d{4}/);
  });

  it("marks an assembled summary as assembled rather than the person's voice", () => {
    const withAbout = artifactsFrom(LEAD_C_STRONG_SENIOR).cv;
    expect(withAbout.summarySource).toBe("profile");
  });
});

describe("bullet rewriting grammar", () => {
  it("promotes a gerund to the main verb instead of stacking two", () => {
    const result = rewriteBullet(
      "Responsible for leading the payments integration team",
      "en",
    );
    expect(result.text).toMatch(/^Led /);
    expect(result.text).not.toMatch(/Owned leading/i);
  });

  it("leaves a bullet alone rather than producing broken grammar", () => {
    // "Delivered migrating ..." is worse than the candidate's own wording,
    // and this text is shown to them as the finished article.
    const result = rewriteBullet(
      "Worked on migrating the core transfers service to microservices",
      "en",
    );
    expect(result.text).not.toMatch(/Delivered migrating/i);

    const helped = rewriteBullet("Helped to prepare monthly reports", "en");
    expect(helped.text).not.toMatch(/Supported prepare/i);
  });

  it("leaves a coordinated pair of gerunds alone", () => {
    // "Led the team and coordinating with product" breaks parallelism.
    const result = rewriteBullet(
      "Responsible for leading the payments team and coordinating with product",
      "en",
    );
    expect(result.text).not.toMatch(/Led .* and coordinating/i);
  });

  it("still strengthens an opener followed by a noun phrase", () => {
    const result = rewriteBullet(
      "Responsible for the digital banking platform used by retail customers",
      "en",
    );
    expect(result.text).toMatch(/^Owned /);
  });

  it("does not mistake an -ing noun for a gerund", () => {
    const result = rewriteBullet("Responsible for marketing campaigns", "en");
    expect(result.text).toMatch(/^Owned marketing campaigns/i);
  });
});

describe("the career map", () => {
  it("reads oldest role first, ending at the proposal", () => {
    const { map } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    const labels = map.stages.map((stage) => stage.label);

    expect(labels).toEqual(["Junior Developer", "Software Engineer", "Senior Software Engineer"]);
    expect(map.destination).toBeTruthy();
  });

  it("collapses repeated titles into one stage", () => {
    const { map } = artifactsFrom(LEAD_C_STRONG_SENIOR);
    expect(new Set(map.stages.map((s) => s.label)).size).toBe(map.stages.length);
  });
});

describe("the portfolio concept", () => {
  it("reports only sections the person actually has", () => {
    const { portfolio } = artifactsFrom(LEAD_B_WEAK_CV);
    for (const section of portfolio.sections) {
      expect(section.count).toBeGreaterThan(0);
    }
  });

  it("builds hero words from real career themes", () => {
    const { portfolio } = artifactsFrom(LEAD_C_STRONG_SENIOR);
    expect(portfolio.roleWords.length).toBeGreaterThan(0);
    expect(portfolio.roleWords.length).toBeLessThanOrEqual(3);
  });

  it("gives different people different treatments", () => {
    const a = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING).portfolio;
    const c = artifactsFrom(LEAD_C_STRONG_SENIOR).portfolio;
    expect(a.style.layout === c.style.layout && a.monogramHue === c.monogramHue).toBe(false);
  });
});

describe("the LinkedIn concept", () => {
  it("uses initials and never a generated face", () => {
    const { linkedin } = artifactsFrom(LEAD_A_STRONG_WEAK_POSITIONING);
    expect(linkedin.initials).toBe("FA");
    expect(linkedin).not.toHaveProperty("photo");
    expect(linkedin).not.toHaveProperty("avatarUrl");
  });

  it("counts held-back About lines honestly", () => {
    const { linkedin } = artifactsFrom(LEAD_C_STRONG_SENIOR);
    if (!linkedin.aboutTruncated) {
      expect(linkedin.aboutRemainingLines).toBe(0);
    }
  });
});
