import { describe, expect, it } from "vitest";

import { analyzeCareerPresence } from "./analysis";
import { buildHeroCopy } from "./note";
import { emptyProfile, type CareerProfile } from "./profile";
import {
  dropIfDuplicate,
  sanitizeArtifactText,
} from "./sources/classify";

/**
 * The hero sentence and the artifact sanitation.
 *
 * Both exist for the same reason: the prospect is checking whether a person
 * actually looked. A templated opening line and a stray "logo" in their CV
 * are two ways of answering that question badly.
 */

function withRole(over: Partial<CareerProfile["experience"][number]> = {}) {
  return {
    title: "Coordinator",
    organization: "Company Ltd",
    location: null,
    startYear: 2015,
    endYear: null,
    isCurrent: true,
    bullets: ["Responsible for reports"],
    rawDateText: null,
    ...over,
  };
}

describe("the hero sentence", () => {
  it("differs between two different careers", () => {
    const a = emptyProfile();
    a.inferred.careerThemes = ["Marketing & growth", "Healthcare"];
    a.inferred.yearsExperience = 8;
    a.experience = [withRole()];

    const b = emptyProfile();
    b.inferred.yearsExperience = 12;
    b.experience = [withRole()];

    const copyA = buildHeroCopy(a, analyzeCareerPresence(a), "Noura");
    const copyB = buildHeroCopy(b, analyzeCareerPresence(b), "Khalid");

    expect(copyA.headline).not.toBe(copyB.headline);
    expect(copyA.headlineAr).not.toBe(copyB.headlineAr);
  });

  it("names the person when the name is known", () => {
    const profile = emptyProfile();
    profile.experience = [withRole()];
    const copy = buildHeroCopy(profile, analyzeCareerPresence(profile), "Noura");
    expect(copy.headline.startsWith("Noura,")).toBe(true);
    expect(copy.headlineAr.startsWith("Noura،")).toBe(true);
  });

  it("reads as a sentence when there is no confirmed name", () => {
    const profile = emptyProfile();
    profile.experience = [withRole()];
    const copy = buildHeroCopy(profile, analyzeCareerPresence(profile), null);

    expect(copy.headline).not.toMatch(/^,/);
    expect(copy.headline[0]).toBe(copy.headline[0]?.toUpperCase());
  });

  it("records what it keyed off, for the operator", () => {
    const profile = emptyProfile();
    profile.inferred.careerThemes = ["Marketing & growth", "Healthcare"];
    profile.experience = [withRole()];
    const copy = buildHeroCopy(profile, analyzeCareerPresence(profile), "X");
    expect(copy.basis.length).toBeGreaterThan(0);
  });
});

describe("artifact sanitation", () => {
  it("strips interface suffixes welded onto real values", () => {
    expect(sanitizeArtifactText("Prince Sattam bin Abdulaziz University logo")).toBe(
      "Prince Sattam bin Abdulaziz University",
    );
    expect(sanitizeArtifactText("Acme Corp company logo")).toBe("Acme Corp");
    expect(sanitizeArtifactText("جامعة الملك سعود شعار")).toBe("جامعة الملك سعود");
  });

  it("drops values that are nothing but interface text", () => {
    for (const noise of ["Show all", "connections", "See more", "عرض الكل"]) {
      expect(sanitizeArtifactText(noise)).toBeNull();
    }
  });

  it("strips a trailing connection count", () => {
    expect(sanitizeArtifactText("Riyadh, Saudi Arabia · 500+ connections")).toBe(
      "Riyadh, Saudi Arabia",
    );
  });

  it("leaves ordinary values untouched", () => {
    expect(sanitizeArtifactText("Customer Service Supervisor")).toBe(
      "Customer Service Supervisor",
    );
  });

  it("drops a value that merely repeats one already shown", () => {
    // A CV that prints the candidate's name under their name reads as broken.
    expect(dropIfDuplicate("Nouf Rashid", "Nouf Rashid")).toBeNull();
    expect(dropIfDuplicate("Customer Service Supervisor", "Nouf Rashid")).toBe(
      "Customer Service Supervisor",
    );
  });

  it("compares ignoring case and folding", () => {
    expect(dropIfDuplicate("NOUF RASHID", "Nouf Rashid")).toBeNull();
  });
});
