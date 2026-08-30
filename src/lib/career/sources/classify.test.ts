import { describe, expect, it } from "vitest";

import { analyzeCareerPresence } from "../analysis";
import { generateIntelligence } from "../intelligence";
import { buildCareerProfile } from "../normalize";

import { classifyLine, isUsableJobTitle } from "./classify";
import { cleanLinkedInPaste, extractPastedHeadline } from "./linkedinPaste";

/**
 * Line classification, and the positioning it protects.
 *
 * These exist because a preview went out proposing "Al Kharj | HR & talent"
 * as a prospect's professional positioning — Al Kharj being the governorate
 * she works in. The parser had no section headings to anchor on and fell
 * back to "a short line inside the experience block is a role header", which
 * is true of the title and false of the five sibling lines LinkedIn renders
 * beside it.
 */

describe("locations are never job titles", () => {
  const places = [
    "Al Kharj",
    "Riyadh",
    "الرياض",
    "الخرج",
    "Riyadh, Saudi Arabia",
    "Al Kharj, Riyadh, Saudi Arabia · On-site",
    "المملكة العربيه السعوديه · On-site",
  ];

  for (const place of places) {
    it(`classifies ${JSON.stringify(place)} as a location`, () => {
      expect(classifyLine(place).classification).toBe("location");
      expect(isUsableJobTitle(place)).toBe(false);
    });
  }

  it("recognises a place it has never heard of by its work arrangement", () => {
    // The gazetteer cannot be complete, so the structural signal has to carry
    // this case on its own.
    const result = classifyLine("Nkpor, Anambra, Nigeria · On-site");
    expect(result.classification).toBe("location");
    expect(result.signals).toContain("trailing-work-arrangement");
  });
});

describe("skills and topics are never job titles", () => {
  const topics = [
    "رضاء العميل",
    "Customer Satisfaction",
    "Teamwork",
    "Communication",
    "Leadership",
    "خدمة العملاء",
  ];

  for (const topic of topics) {
    it(`classifies ${JSON.stringify(topic)} as a skill or topic`, () => {
      expect(classifyLine(topic).classification).toBe("skill_or_topic");
      expect(isUsableJobTitle(topic)).toBe(false);
    });
  }

  it("recognises LinkedIn's skills chip by its generated tail", () => {
    const result = classifyLine("رضاء العميل, إجادة الكمبيوتر and +12 skills");
    expect(result.classification).toBe("skill_or_topic");
    expect(result.confidence).toBeGreaterThanOrEqual(0.9);
  });
});

describe("work arrangements and section labels", () => {
  it("does not treat On-site as a role", () => {
    expect(classifyLine("On-site").classification).toBe("work_arrangement");
    expect(isUsableJobTitle("On-site")).toBe(false);
  });

  for (const label of ["Skills", "Experience", "المهارات", "الخبرات", "التعليم"]) {
    it(`treats ${JSON.stringify(label)} as a section label`, () => {
      expect(classifyLine(label).classification).toBe("section_label");
      expect(isUsableJobTitle(label)).toBe(false);
    });
  }
});

describe("real job titles still classify correctly", () => {
  const titles = [
    "Customer Service Supervisor",
    "HR Specialist",
    "Operations Coordinator",
    "مشرف خدمة عملاء",
    "أخصائي موارد بشرية",
    "منسق عمليات",
    "Supervisor",
  ];

  for (const title of titles) {
    it(`classifies ${JSON.stringify(title)} as a job title`, () => {
      expect(classifyLine(title).classification).toBe("job_title");
      expect(isUsableJobTitle(title)).toBe(true);
    });
  }

  it("does not mistake an employer for a place because of its country word", () => {
    // "الشركة السعودية ..." contains the token for "Saudi"; the organisation
    // word has to win, or the employer becomes a location.
    const result = classifyLine("الشركة السعودية للعدد والادوات ساكو");
    expect(result.classification).toBe("employer");
  });

  it("treats a long sentence containing a role noun as free text", () => {
    const result = classifyLine(
      "Responsible for supporting the operations manager across three sites",
    );
    expect(result.classification).not.toBe("job_title");
  });
});

/* -------------------------------------------------------------------------- */
/* End to end                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The structure that produced the bug, with an invented person.
 *
 * Mirrors a real paste: a header, an activity feed carrying a stranger's
 * headline, then a role block whose title is followed by an employer, a
 * skills chip, a second role, dates, and a location with a work arrangement.
 * Deliberately carries no section headings, which is the condition the
 * original profile was in and the reason the parser had nothing to anchor to.
 */
const PASTE_WITH_CHROME = `Cover photo
Sara Alotaibi
Customer service advisor 10 years experience
Riyadh, Saudi Arabia
500+ connections
Show all
View Mahmoud Salama’s profile
Mahmoud Salama
Remote Senior Accountant · Chief Accountant · Accounting Manager · IFRS & Tax Compliance
2mo
1,204
40
View company: SALMA ALANAZI HR
SALMA ALANAZI HR
3mo
Talent Acquisition & HR Operations · Leadership Coach · Career Advisor
541
مشرف خدمة عملاء
شركة الأدوات المحدودة
رضاء العميل, إجادة الكمبيوتر and +12 skills
Supervisor
شركة الأدوات المحدودة
Feb 2016 - Present
Al Kharj, Riyadh, Saudi Arabia · On-site
Education
Prince Sattam bin Abdulaziz University
Bachelor of Business Administration - BBA
Skills
آداب الهاتف`;

function parse(raw: string) {
  const cleaned = cleanLinkedInPaste(raw);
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
  return { cleaned, profile, intelligence: generateIntelligence(profile, analysis) };
}

describe("a pasted profile with chrome, a feed and no section headings", () => {
  it("never promotes a location into a role or the positioning", () => {
    const { profile, intelligence } = parse(PASTE_WITH_CHROME);

    const titles = [
      profile.identity.currentTitle,
      ...profile.experience.map((role) => role.title),
    ].filter(Boolean);

    expect(titles).not.toContain("Al Kharj");
    expect(intelligence.headline.proposed).not.toMatch(/Al Kharj/i);
  });

  it("never promotes a skills chip or a work arrangement into a role", () => {
    const { profile, intelligence } = parse(PASTE_WITH_CHROME);

    const titles = [
      profile.identity.currentTitle,
      ...profile.experience.map((role) => role.title),
    ].filter((title): title is string => Boolean(title));

    for (const title of titles) {
      expect(isUsableJobTitle(title)).toBe(true);
    }
    expect(intelligence.headline.proposed).not.toMatch(/On-site|رضاء العميل/);
  });

  it("keeps the header location as a location", () => {
    const { profile } = parse(PASTE_WITH_CHROME);
    expect(profile.identity.location).toMatch(/Riyadh/);
  });

  it("drops the activity feed so a stranger's field is not adopted", () => {
    const { cleaned, profile } = parse(PASTE_WITH_CHROME);

    expect(cleaned.text).not.toMatch(/Mahmoud Salama|SALMA ALANAZI/);
    // The feed's only professional vocabulary is accountancy and HR; neither
    // is this person's field, and neither may reach her themes.
    expect(profile.inferred.careerThemes.join(" ")).not.toMatch(
      /Finance & accounting/i,
    );
  });

  it("still finds the real role", () => {
    const { profile } = parse(PASTE_WITH_CHROME);
    const titles = profile.experience
      .map((role) => role.title)
      .filter((title): title is string => Boolean(title));

    expect(titles.length).toBeGreaterThan(0);
    expect(titles.some((t) => /Supervisor|مشرف/.test(t))).toBe(true);
  });
});

describe("the positioning guard", () => {
  it("falls back to the evidenced domain rather than using a bad title", () => {
    // Every stored "title" here is something else, which is exactly the state
    // the live record was in.
    const { intelligence } = parse(PASTE_WITH_CHROME);
    expect(intelligence.headline.proposed.trim().length).toBeGreaterThan(0);
    expect(intelligence.headline.proposed).not.toMatch(
      /Al Kharj|On-site|رضاء العميل/,
    );
  });
});

describe("the title guard is asymmetric on purpose", () => {
  it("accepts a legitimate occupation the role-noun list does not name", () => {
    // A whitelist of job titles cannot be completed. Absence of a known role
    // noun is not evidence that something is not a title.
    for (const title of ["Barista", "Chef", "Welder", "Pilot", "Electrician"]) {
      expect(isUsableJobTitle(title)).toBe(true);
    }
  });

  it("still refuses anything positively identified as not a title", () => {
    for (const bad of ["Al Kharj", "On-site", "رضاء العميل", "Skills", "Feb 2016 - Present"]) {
      expect(isUsableJobTitle(bad)).toBe(false);
    }
  });

  it("refuses a sentence, which is a responsibility rather than a title", () => {
    expect(
      isUsableJobTitle("Handled escalations for the retail team across three branches."),
    ).toBe(false);
  });
});
