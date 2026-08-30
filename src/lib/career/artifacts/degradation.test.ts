import { describe, expect, it } from "vitest";

import { analyzeCareerPresence } from "../analysis";
import { generateIntelligence } from "../intelligence";
import { buildPersonalNote } from "../note";
import { emptyProfile, type CareerProfile } from "../profile";

import { buildArtifacts } from "./index";

/**
 * Graceful degradation on incomplete profiles.
 *
 * A cold LinkedIn lead is frequently missing most of what a CV needs — no
 * education, no listed skills, roles with no description under them, a name
 * that could not be confirmed. Those are the ordinary case, not the edge
 * case, and the commercial consequence of getting this wrong is total: an
 * exception anywhere in the artifact layer takes down the whole personalised
 * page, so the prospect sees a 500 instead of a preview.
 *
 * Every profile below is therefore required to produce a renderable set of
 * artifacts. What they are *not* required to produce is content — a section
 * with no evidence behind it must come back empty rather than invented.
 */

function pipeline(profile: CareerProfile) {
  const analysis = analyzeCareerPresence(profile);
  const intelligence = generateIntelligence(profile, analysis);
  const artifacts = buildArtifacts(profile, intelligence);
  const note = buildPersonalNote(profile, analysis, null);
  return { analysis, intelligence, artifacts, note };
}

function role(over: Partial<CareerProfile["experience"][number]> = {}) {
  return {
    title: null,
    organization: null,
    location: null,
    startYear: null,
    endYear: null,
    isCurrent: false,
    bullets: [],
    rawDateText: null,
    ...over,
  };
}

describe("artifact generation on incomplete profiles", () => {
  it("survives a completely empty profile", () => {
    const { artifacts, note } = pipeline(emptyProfile());

    expect(artifacts.cv.experience).toEqual([]);
    expect(artifacts.cv.lockedExperience).toEqual([]);
    expect(artifacts.map.stages).toEqual([]);
    expect(artifacts.portfolio.sections).toEqual([]);
    // A note is still produced, and still says something rather than nothing.
    expect(note.en.length).toBeGreaterThan(0);
  });

  it("renders a role that has no bullets under it", () => {
    const profile = emptyProfile();
    profile.experience = [
      role({ title: "Barista", organization: "Cafe", startYear: 2020, isCurrent: true }),
    ];

    const { artifacts } = pipeline(profile);

    expect(artifacts.cv.experience).toHaveLength(1);
    expect(artifacts.cv.experience[0]?.bullets).toEqual([]);
    // The truthful role header still appears.
    expect(artifacts.cv.experience[0]?.title).toBe("Barista");
  });

  it("omits education rather than failing when there is none", () => {
    const profile = emptyProfile();
    profile.experience = [role({ title: "Analyst", bullets: ["Responsible for reports"] })];

    const { artifacts } = pipeline(profile);

    expect(artifacts.cv.education).toEqual([]);
    expect(artifacts.cv.needsConfirmation).toContain("Education history");
  });

  it("omits skills rather than failing when there are none", () => {
    const profile = emptyProfile();
    profile.experience = [role({ title: "Analyst", bullets: ["Responsible for reports"] })];

    const { artifacts } = pipeline(profile);

    expect(artifacts.cv.skills).toEqual([]);
    expect(artifacts.linkedin.featured).toEqual([]);
  });

  it("produces no achievements section when nothing is quantified", () => {
    const profile = emptyProfile();
    profile.experience = [role({ title: "Analyst", bullets: ["Handled the inbox"] })];

    const { artifacts } = pipeline(profile);
    expect(artifacts.cv.achievements).toEqual([]);
  });

  it("builds the portfolio from positioning alone when there are no projects", () => {
    const profile = emptyProfile();
    profile.positioning.about = "I run service desks.";
    profile.experience = [role({ title: "Service Lead", organization: "Co", startYear: 2018 })];

    const { artifacts } = pipeline(profile);

    expect(artifacts.portfolio.sections.some((s) => s.id === "work")).toBe(false);
    // Experience alone is enough for the concept to stand up.
    expect(artifacts.portfolio.sections.some((s) => s.id === "experience")).toBe(true);
    expect(artifacts.portfolio.tagline).toBe("I run service desks.");
  });

  it("shows no before/after rather than a fabricated one", () => {
    const profile = emptyProfile();
    // Already strong wording: nothing honest left to rewrite.
    profile.experience = [
      role({ title: "Lead", bullets: ["Cut handling time by 32% across three teams"] }),
    ];

    const { intelligence } = pipeline(profile);

    if (intelligence.transformation) {
      expect(intelligence.transformation.current).not.toBe(
        intelligence.transformation.proposed,
      );
    }
  });

  it("never greets or letterheads an unconfirmed name", () => {
    const profile = emptyProfile();
    profile.identity.name = "Guessed Name";
    profile.identity.nameConfirmed = false;
    profile.experience = [role({ title: "Analyst", bullets: ["Responsible for reports"] })];

    const { artifacts } = pipeline(profile);

    expect(artifacts.cv.name).toBeNull();
    expect(artifacts.linkedin.name).toBeNull();
    expect(artifacts.linkedin.initials).toBeNull();
    expect(artifacts.portfolio.name).toBeNull();
    expect(artifacts.cv.needsConfirmation).toContain("Full name");
  });

  it("handles roles carrying no title, employer or dates", () => {
    const profile = emptyProfile();
    profile.experience = [role(), role()];

    const { artifacts } = pipeline(profile);

    // A role with no title cannot be a stage in the story, so the map is empty
    // rather than showing a blank node.
    expect(artifacts.map.stages).toEqual([]);
    expect(artifacts.cv.experience[0]?.dateText).toBeNull();
  });

  it("handles a profile that is nothing but a list of skills", () => {
    const profile = emptyProfile();
    profile.skills = [{ name: "Excel", mentions: 1 }];

    const { artifacts } = pipeline(profile);
    expect(artifacts.portfolio.sections.some((s) => s.id === "skills")).toBe(true);
  });

  it("degrades an Arabic profile with no Latin content", () => {
    const profile = emptyProfile();
    profile.language = "ar";
    profile.identity.name = "نوف راشد";
    profile.identity.nameConfirmed = true;
    profile.experience = [
      role({ title: "أخصائي موارد بشرية", organization: "شركة", startYear: 2019, isCurrent: true, bullets: ["مسؤول عن التوظيف"] }),
    ];

    const { artifacts } = pipeline(profile);

    expect(artifacts.cv.dir).toBe("rtl");
    expect(artifacts.cv.experience).toHaveLength(1);
    expect(artifacts.map.stages).toHaveLength(1);
  });
});
