import { describe, expect, it } from "vitest";

import { normalizeCV } from "./normalize";
import { isBulletLine, stripBulletGlyph } from "./text";

/**
 * Regression tests for the three parser fixes made after the 17-CV
 * calibration batch. Each block names the real document that motivated it.
 *
 * The shared shape below is deliberately a complete little CV rather than a
 * fragment: section detection depends on what surrounds a heading, so a
 * heading tested in isolation proves nothing about how it behaves in a
 * document.
 */
function cv(skillsBlock: string): string {
  return `Sarah Ahmed Hassan
sarah.hassan@example.com | Riyadh, Saudi Arabia

SUMMARY
Operations professional with seven years of experience in retail supply chain
management across the Gulf region.

EXPERIENCE
Operations Manager - Almarai Company, Riyadh
Mar 2021 - Present
- Owned daily warehouse operations across three distribution sites
- Negotiated contract renewals with fourteen separate suppliers

${skillsBlock}

EDUCATION
Bachelor of Business Administration, King Saud University, 2018
`;
}

const SKILL_LIST = "Supply Chain Management, Vendor Negotiation, SAP, Inventory Control";

/* -------------------------------------------------------------------------- */
/* Fix 1 — skills headings the lexicon did not list                           */
/* -------------------------------------------------------------------------- */

describe("skills heading recognition", () => {
  it("resolves 'SKILLS AND TOOLS' and extracts the list beneath it", () => {
    // Ahmed Jaad CV Devops.pdf — was told "no skills could be extracted".
    const doc = normalizeCV(cv(`SKILLS AND TOOLS\n${SKILL_LIST}`));

    expect(doc.sections.map((s) => s.type)).toContain("skills");
    expect(doc.skills).toContain("Supply Chain Management");
    expect(doc.skills).toContain("SAP");
    expect(doc.skills.length).toBeGreaterThanOrEqual(4);
  });

  it("resolves 'Personal Skills' and extracts the list beneath it", () => {
    // _اساسي بحت fancy_cv (1).pdf — same false finding.
    const doc = normalizeCV(cv(`Personal Skills\n${SKILL_LIST}`));

    expect(doc.sections.map((s) => s.type)).toContain("skills");
    expect(doc.skills).toContain("Vendor Negotiation");
  });

  it("generalises beyond the two confirmed forms", () => {
    // None of these are literal lexicon entries; each resolves through the
    // connective or qualifier rule onto an alias that already exists.
    for (const heading of [
      "Tools and Technologies",
      "Skills & Competencies",
      "Core Personal Skills",
      "Additional Skills",
      "Technologies / Tools",
    ]) {
      const doc = normalizeCV(cv(`${heading}\n${SKILL_LIST}`));
      expect(
        doc.sections.map((s) => s.type),
        `heading "${heading}" should name the skills section`,
      ).toContain("skills");
      expect(doc.skills.length, `heading "${heading}"`).toBeGreaterThanOrEqual(4);
    }
  });

  it("resolves the Arabic qualifier form", () => {
    const doc = normalizeCV(cv(`المهارات الشخصية\n${SKILL_LIST}`));
    expect(doc.sections.map((s) => s.type)).toContain("skills");
  });

  it("does not let a qualifier drag an unrelated heading into a section", () => {
    // "Personal information" is a real heading in one batch CV. Stripping the
    // qualifier must not make it match anything.
    const doc = normalizeCV(cv(`Personal information\n${SKILL_LIST}`));
    expect(doc.sections.map((s) => s.type)).not.toContain("skills");
  });

  it("keeps a connective heading whose parts name different sections out of both", () => {
    // "Education and Experience" names two sections; adopting either would be
    // a guess. The rule requires every part to agree.
    const doc = normalizeCV(cv(`Education and Experience\n${SKILL_LIST}`));
    expect(doc.skills).toHaveLength(0);
  });

  it("leaves the existing literal aliases working", () => {
    for (const heading of ["Skills", "Technical Skills", "Core Competencies", "المهارات"]) {
      const doc = normalizeCV(cv(`${heading}\n${SKILL_LIST}`));
      expect(doc.sections.map((s) => s.type), heading).toContain("skills");
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Fix 2 — sidebar layouts that emit the heading after its content            */
/* -------------------------------------------------------------------------- */

/** The flattened shape of a two-column CV: content column, then label column. */
const SIDEBAR_CV = `+964 (773) 200 8494 ali@example.com Iraq, Baghdad
Arabic : native / Local Arabic : native / very good
Communication -- Time Management -- Problem Solving -- Teamwork -- Microsoft Word
Data Entry -- Data Auditing -- Payroll Processing
Contact
Skills
Languages
Work Experience
Education
ALI SABAH JABR
Bachelor of Administration and Economics
Accountant at Baghdad Trading Company
Jan 2019 - Present
Prepared monthly reconciliations for a portfolio of thirty corporate accounts
`;

describe("sidebar skills recovery", () => {
  it("recovers a skills list emitted before its heading", () => {
    // علي صباح جبر (EN)_241115_091920.pdf
    const doc = normalizeCV(SIDEBAR_CV);

    expect(doc.skills).toContain("Communication");
    expect(doc.skills).toContain("Time Management");
    expect(doc.skills).toContain("Microsoft Word");
    expect(doc.skills).toContain("Data Entry");
    expect(doc.skills.length).toBeGreaterThanOrEqual(6);
  });

  it("stops at the languages row above, which uses a different delimiter", () => {
    const doc = normalizeCV(SIDEBAR_CV);
    expect(doc.skills.join(" | ")).not.toMatch(/native/i);
  });

  it("never reaches the contact line", () => {
    const doc = normalizeCV(SIDEBAR_CV);
    expect(doc.skills.join(" | ")).not.toMatch(/@|964/);
  });

  it("prefers the section's own content when the layout is normal", () => {
    const doc = normalizeCV(cv(`Skills\n${SKILL_LIST}`));
    expect(doc.skills).toContain("SAP");
    // Nothing from the experience block above the heading leaked in.
    expect(doc.skills.join(" | ")).not.toMatch(/Almarai|warehouse/i);
  });

  it("extracts nothing when there is no skills section at all", () => {
    const doc = normalizeCV(cv("AWARDS\nEmployee of the Year, 2022"));
    expect(doc.skills).toHaveLength(0);
  });

  it("does not adopt unrelated short text sitting before an empty heading", () => {
    // A prose line and a two-item list are both below the threshold the
    // fallback requires, so an empty skills section stays empty.
    const doc = normalizeCV(`Sarah Hassan
sarah@example.com

EXPERIENCE
Operations Manager at Almarai, Riyadh
Jan 2020 - Present
Led the warehouse team and reported to the regional director each month
Riyadh, Saudi Arabia
Skills
EDUCATION
Bachelor of Business Administration, 2018
`);
    expect(doc.skills).toHaveLength(0);
  });

  it("does not adopt a sentence that merely contains commas", () => {
    const doc = normalizeCV(`Sarah Hassan
sarah@example.com

EXPERIENCE
Operations Manager at Almarai, Riyadh
Jan 2020 - Present
I am organised, dependable, and calm under pressure, and I enjoy my work
Skills
EDUCATION
Bachelor of Business Administration, 2018
`);
    expect(doc.skills).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Fix 3 — "+" is a bullet only when a space follows it                       */
/* -------------------------------------------------------------------------- */

describe("bullet classification", () => {
  it("does not treat a Saudi dialling code as a bullet", () => {
    // CV.Nouf .pdf — the "+" was stripped from her own phone number.
    expect(isBulletLine("+966 55 483 3419")).toBe(false);
    expect(stripBulletGlyph("+966 55 483 3419")).toBe("+966 55 483 3419");
  });

  it("does not treat any international dialling code as a bullet", () => {
    for (const phone of ["+964 (773) 200 8494", "+44 20 7946 0958", "+1 415 555 0132"]) {
      expect(isBulletLine(phone), phone).toBe(false);
      expect(stripBulletGlyph(phone), phone).toBe(phone);
    }
  });

  it("still treats '+ item' as a bullet", () => {
    expect(isBulletLine("+ Managed the warehouse team")).toBe(true);
    expect(stripBulletGlyph("+ Managed the warehouse team")).toBe(
      "Managed the warehouse team",
    );
  });

  it("leaves the standard bullet glyphs unchanged", () => {
    const cases: Array<[string, string]> = [
      ["• Owned daily operations", "Owned daily operations"],
      ["- Owned daily operations", "Owned daily operations"],
      ["– Owned daily operations", "Owned daily operations"],
      ["* Owned daily operations", "Owned daily operations"],
      ["▪ Owned daily operations", "Owned daily operations"],
      ["● Owned daily operations", "Owned daily operations"],
    ];
    for (const [input, expected] of cases) {
      expect(isBulletLine(input), input).toBe(true);
      expect(stripBulletGlyph(input), input).toBe(expected);
    }
  });

  it("keeps a phone line verbatim through full normalisation", () => {
    const doc = normalizeCV(`Nouf Rashed Almursil
Customer Service Supervisor
ABOUT ME
Highly accomplished supervisor with ten years of experience in retail
operations and customer service leadership across the region.
+966 55 483 3419 nalgabbani31@example.com Al-Kharj, Saudi Arabia
EDUCATION
Bachelor of Home Economics, Prince Sattam University, 2014
`);
    const summary = doc.sectionMap.get("summary");
    expect(summary?.text).toContain("+966 55 483 3419");
  });
});
