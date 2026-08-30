import { describe, expect, it } from "vitest";

import { normalizeForMatch } from "../analysis/text";

import { analyzeCareerPresence } from "./analysis";
import { computeConversionScore, deriveFunnelStage } from "./conversion";
import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_B_WEAK_CV,
  LEAD_C_STRONG_SENIOR,
  LEAD_D_INSUFFICIENT,
} from "./__fixtures__/profiles";
import { generateIntelligence } from "./intelligence";
import { displayNameFromSlug, parseLinkedInProfile } from "./linkedin";
import { buildCareerProfile } from "./normalize";
import { recommendOffer } from "./offer";
import { generateOutreach } from "./outreach";
import { confirmedRatio } from "./profile";
import { introducedWords, runQualityGate } from "./quality";
import { cleanLinkedInPaste, looksLikeLinkedInPaste } from "./sources/linkedinPaste";
import { isUsableProfile } from "./sources/providers";

/**
 * The revenue loop, end to end, without a database.
 *
 * Every stage between a pasted profile and a ready-to-send preview is a pure
 * function, which is what makes this testable at all — and is itself the
 * point. The parts that decide what a prospect is told are deterministic;
 * only the wording pass is optional and model-driven, and it is held to the
 * containment rules asserted here.
 */

function profileFor(text: string) {
  const cleaned = cleanLinkedInPaste(text);
  return buildCareerProfile({
    text: cleaned.text,
    source: "linkedin_import",
  });
}

function pipelineFor(text: string) {
  const profile = profileFor(text);
  const analysis = analyzeCareerPresence(profile);
  const intelligence = generateIntelligence(profile, analysis);
  const quality = runQualityGate({
    profile,
    analysis,
    intelligence,
    hasPreviewUrl: true,
    hasOffer: true,
  });
  return { profile, analysis, intelligence, quality };
}

/* -------------------------------------------------------------------------- */
/* LinkedIn URL handling                                                      */
/* -------------------------------------------------------------------------- */

describe("LinkedIn URLs", () => {
  it("parses every shape an operator might paste", () => {
    const expected = "https://www.linkedin.com/in/faisal-al-harbi";
    for (const input of [
      "https://www.linkedin.com/in/faisal-al-harbi",
      "linkedin.com/in/faisal-al-harbi",
      "https://linkedin.com/in/faisal-al-harbi/",
      "https://www.linkedin.com/in/faisal-al-harbi?originalSubdomain=sa",
      "  https://sa.linkedin.com/in/Faisal-Al-Harbi  ",
    ]) {
      expect(parseLinkedInProfile(input)?.url, input).toBe(expected);
    }
  });

  it("rejects anything that is not a personal profile", () => {
    for (const input of [
      "https://www.linkedin.com/company/acme",
      "https://www.linkedin.com/feed/update/12345",
      "https://example.com/in/someone",
      "not a url",
      "",
    ]) {
      expect(parseLinkedInProfile(input), input).toBeNull();
    }
  });

  it("derives a plausible name and drops LinkedIn's disambiguator", () => {
    expect(displayNameFromSlug("faisal-al-harbi")).toBe("Faisal Al Harbi");
    expect(displayNameFromSlug("khalid-almutairi-b8241a37")).toBe(
      "Khalid Almutairi",
    );
    expect(displayNameFromSlug("noura-aldossari-phd")).toBe("Noura Aldossari");
  });
});

/* -------------------------------------------------------------------------- */
/* Paste cleanup                                                              */
/* -------------------------------------------------------------------------- */

describe("pasted profile cleanup", () => {
  it("recognises a LinkedIn paste and leaves other text alone", () => {
    expect(looksLikeLinkedInPaste(LEAD_A_STRONG_WEAK_POSITIONING)).toBe(true);
    expect(
      looksLikeLinkedInPaste("Just a paragraph about someone's career."),
    ).toBe(false);
  });

  it("removes the DOM's doubled labels without losing content", () => {
    const cleaned = cleanLinkedInPaste(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(cleaned.removedLines).toBeGreaterThan(0);
    // The role appeared twice in the source and must appear once now — as
    // part of the single rebuilt header for that position.
    const headers = cleaned.text
      .split("\n")
      .filter((line) => line.includes("Senior Software Engineer"));
    expect(headers).toHaveLength(1);
    expect(headers[0]).toBe(
      "Senior Software Engineer — Riyad Bank — Jan 2019 - Present",
    );

    // Interface text is gone; the person's own words are not.
    expect(cleaned.text).not.toMatch(/Show all 14 skills/);
    expect(cleaned.text).not.toMatch(/\d+\+?\s*connections/i);
    expect(cleaned.text).toContain("core transfers service");
    // …while leaving the word alone where the person used it themselves.
    expect(cleaned.text).toContain("Absher service connections");
    // The connection count is trimmed off the location line without taking
    // the location with it.
    expect(cleaned.text).toMatch(/^Riyadh, Saudi Arabia$/m);
  });

  it("does not read a substring as a domain claim", () => {
    // "soc" is a cybersecurity term and a substring of "Social Media". A
    // marketing coordinator must not be told they have security experience.
    const profile = profileFor(LEAD_B_WEAK_CV);
    expect(profile.inferred.careerThemes).not.toContain("Cybersecurity");
    expect(profile.inferred.careerThemes).toContain("Marketing & growth");
  });

  it("drops the employment type rather than letting it become a job title", () => {
    const cleaned = cleanLinkedInPaste(LEAD_A_STRONG_WEAK_POSITIONING);
    expect(cleaned.text).not.toMatch(/Full-time/i);

    // The consequence that matters: the title is the title.
    const profile = profileFor(LEAD_A_STRONG_WEAK_POSITIONING);
    expect(profile.identity.currentTitle).toBe("Senior Software Engineer");
    for (const role of profile.experience) {
      expect(role.title).not.toMatch(/full-time/i);
      expect(role.organization).not.toMatch(/full-time/i);
    }
  });

  it("rebuilds each role into one header the normaliser can read", () => {
    const profile = profileFor(LEAD_C_STRONG_SENIOR);

    expect(profile.experience).toHaveLength(3);
    expect(profile.experience.map((role) => role.title)).toEqual([
      "Director of Engineering",
      "Engineering Manager",
      "Senior Software Engineer",
    ]);
    expect(profile.experience.map((role) => role.organization)).toEqual([
      "STC Pay",
      "Tap Payments",
      "Elm Company",
    ]);
    // Every role keeps its own described work rather than having it folded
    // into the header.
    for (const role of profile.experience) {
      expect(role.bullets.length).toBeGreaterThan(0);
    }
  });

  it("keeps a banking bullet as a bullet rather than an employer", () => {
    // "Responsible for the digital banking platform…" contains "bank", which
    // the CV normaliser reads as an organisation hint. It is a description.
    const profile = profileFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const first = profile.experience[0];

    expect(first?.organization).toBe("Riyad Bank");
    expect(
      first?.bullets.some((bullet) =>
        bullet.includes("digital banking platform"),
      ),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Normalisation and provenance                                               */
/* -------------------------------------------------------------------------- */

describe("profile normalisation", () => {
  it("extracts roles, skills and a headline from a pasted profile", () => {
    const profile = profileFor(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(profile.experience.length).toBeGreaterThanOrEqual(3);
    expect(profile.skills.length).toBeGreaterThanOrEqual(5);
    expect(profile.education.length).toBeGreaterThanOrEqual(1);
    expect(profile.certifications.length).toBeGreaterThanOrEqual(1);
    expect(profile.inferred.yearsExperience).toBeGreaterThanOrEqual(10);
  });

  it("records provenance for everything it extracted", () => {
    const profile = profileFor(LEAD_C_STRONG_SENIOR);

    expect(profile.provenance.length).toBeGreaterThan(10);
    // The bulk of it comes from what the person wrote, not from inference.
    expect(confirmedRatio(profile)).toBeGreaterThan(0.7);

    const inferred = profile.provenance.filter(
      (entry) => entry.source === "ai_inference",
    );
    // Inference exists and is labelled as inference rather than as fact.
    expect(inferred.length).toBeGreaterThan(0);
    expect(inferred.every((entry) => entry.confidence < 1)).toBe(true);
  });

  it("never marks a slug-derived name as confirmed", () => {
    const profile = buildCareerProfile({
      text: LEAD_A_STRONG_WEAK_POSITIONING,
      source: "linkedin_url",
      known: { name: "Faisal Al Harbi", nameConfirmed: false },
    });
    expect(profile.identity.nameConfirmed).toBe(false);
  });

  it("counts overlapping roles as a span, never a sum", () => {
    const profile = profileFor(LEAD_C_STRONG_SENIOR);
    // 2011 → now is about 14 years; summing the roles would give ~13 and any
    // overlap would inflate it further.
    expect(profile.inferred.yearsExperience).toBeLessThanOrEqual(20);
    expect(profile.inferred.yearsExperience).toBeGreaterThanOrEqual(12);
  });

  it("only counts an achievement when the person quantified it", () => {
    const strong = profileFor(LEAD_C_STRONG_SENIOR);
    const weak = profileFor(LEAD_B_WEAK_CV);

    expect(strong.achievements.length).toBeGreaterThan(2);
    expect(strong.achievements.every((entry) => entry.quantified)).toBe(true);
    expect(weak.achievements.length).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Lead A — strong experience, weak positioning                               */
/* -------------------------------------------------------------------------- */

describe("Lead A: strong experience behind weak positioning", () => {
  it("finds a gap between career strength and presentation", () => {
    const { analysis } = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(analysis.strengthIndex).toBeGreaterThan(analysis.presentationIndex);
    expect(analysis.gap).toBeGreaterThan(5);
    expect(analysis.opportunities).toContain("positioning");
  });

  it("names positioning as the problem rather than the person", () => {
    const { intelligence } = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(intelligence.biggestProblem.en.length).toBeGreaterThan(30);
    expect(intelligence.strongestAdvantage.en.length).toBeGreaterThan(30);
    // Nothing here should read as an insult about their ability.
    expect(intelligence.biggestProblem.en).not.toMatch(
      /weak|poor|bad|unqualified/i,
    );
  });

  it("proposes a headline that adds domain without inventing a level", () => {
    const { intelligence, profile } = pipelineFor(
      LEAD_A_STRONG_WEAK_POSITIONING,
    );

    expect(intelligence.headline.proposed).not.toBe(
      intelligence.headline.current,
    );
    expect(intelligence.headline.components.length).toBeGreaterThan(1);

    // Every component traces to the source text.
    const corpus = profile.evidenceCorpus.map(normalizeForMatch).join("\n");
    for (const component of intelligence.headline.components) {
      expect(corpus, component.text).toContain(
        normalizeForMatch(component.evidence),
      );
    }
  });

  it("recommends a positioning-led package, not a rebuild", () => {
    const { profile, analysis } = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const offer = recommendOffer({
      profile,
      analysis,
      cvScore: null,
      purchasedPackages: [],
    });

    expect(offer.primaryOffer).not.toBeNull();
    expect(["career_presence", "full_transformation"]).toContain(
      offer.primaryOffer,
    );
    expect(offer.confidence).toBeGreaterThan(0.5);
    expect(offer.rationale.length).toBeGreaterThan(2);
  });

  it("passes the quality gate and is ready to send", () => {
    const { quality } = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(
      quality.issues.filter((issue) => issue.severity === "blocking"),
    ).toEqual([]);
    expect(quality.status).toBe("ready");
  });
});

/* -------------------------------------------------------------------------- */
/* Lead B — weak CV, decent record                                            */
/* -------------------------------------------------------------------------- */

describe("Lead B: real work described as duties", () => {
  it("scores achievement strength at zero and says why", () => {
    const { analysis } = pipelineFor(LEAD_B_WEAK_CV);

    const achievement = analysis.dimensions.find(
      (dimension) => dimension.id === "achievement_strength",
    );
    expect(achievement?.score).toBe(0);
    expect(achievement?.reason).toMatch(/number/i);
  });

  it("recommends the rewrite", () => {
    const { profile, analysis } = pipelineFor(LEAD_B_WEAK_CV);
    const offer = recommendOffer({
      profile,
      analysis,
      cvScore: 44,
      purchasedPackages: [],
    });

    expect(offer.primaryOffer).toBe("full_transformation");
  });

  it("produces a before/after from their own words and locks the rest", () => {
    const { intelligence, profile } = pipelineFor(LEAD_B_WEAK_CV);
    const transformation = intelligence.transformation;

    expect(transformation).not.toBeNull();
    if (!transformation) return;

    // The "before" is verbatim from the source.
    const corpus = profile.evidenceCorpus.map(normalizeForMatch).join("\n");
    expect(corpus).toContain(normalizeForMatch(transformation.current));

    expect(transformation.proposed).not.toBe(transformation.current);
    expect(intelligence.additionalCount).toBeGreaterThan(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Lead C — strong senior professional                                        */
/* -------------------------------------------------------------------------- */

describe("Lead C: strong senior professional", () => {
  it("scores well and reads as senior from held titles", () => {
    const { analysis, profile } = pipelineFor(LEAD_C_STRONG_SENIOR);

    expect(analysis.score).toBeGreaterThan(60);
    expect(["senior", "lead", "executive"]).toContain(
      profile.inferred.seniority,
    );
    expect(analysis.strengthIndex).toBeGreaterThan(65);
  });

  it("does not sell an unnecessary rewrite", () => {
    const { profile, analysis } = pipelineFor(LEAD_C_STRONG_SENIOR);
    const offer = recommendOffer({
      profile,
      analysis,
      cvScore: 84,
      purchasedPackages: [],
    });

    // The honest remaining opportunity is presence, not repair.
    expect(offer.primaryOffer).not.toBe("full_transformation");
    expect(["career_presence", "intelligence_review"]).toContain(
      offer.primaryOffer,
    );
  });

  it("recommends nothing at all to someone who already bought everything", () => {
    const { profile, analysis } = pipelineFor(LEAD_C_STRONG_SENIOR);
    const offer = recommendOffer({
      profile,
      analysis,
      cvScore: 84,
      purchasedPackages: ["career_presence"],
    });

    expect(offer.primaryOffer).toBeNull();
    expect(offer.secondaryOffer).toBeNull();
  });

  it("moves an existing customer up the ladder rather than sideways", () => {
    const { profile, analysis } = pipelineFor(LEAD_C_STRONG_SENIOR);
    const offer = recommendOffer({
      profile,
      analysis,
      cvScore: 84,
      purchasedPackages: ["full_transformation"],
    });

    expect(offer.primaryOffer).toBe("career_presence");
  });

  it("builds a portfolio preview from real material only", () => {
    const { intelligence, profile } = pipelineFor(LEAD_C_STRONG_SENIOR);
    const portfolio = intelligence.portfolio;

    expect(portfolio.sections.length).toBeGreaterThan(2);
    for (const section of portfolio.sections) {
      expect(section.count).toBeGreaterThan(0);
    }
    const experience = portfolio.sections.find(
      (section) => section.label === "Experience",
    );
    expect(experience?.count).toBe(profile.experience.length);
  });
});

/* -------------------------------------------------------------------------- */
/* Lead D — not enough to work with                                           */
/* -------------------------------------------------------------------------- */

describe("Lead D: insufficient material", () => {
  it("is rejected before it can become a preview", () => {
    const profile = profileFor(LEAD_D_INSUFFICIENT);
    expect(isUsableProfile(profile)).toBe(false);
  });

  it("fails the quality gate rather than publishing an empty preview", () => {
    const { quality } = pipelineFor(LEAD_D_INSUFFICIENT);

    expect(quality.status).toBe("needs_review");
    expect(
      quality.issues.some((issue) => issue.severity === "blocking"),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* The non-negotiable: no invented facts                                      */
/* -------------------------------------------------------------------------- */

describe("no hallucinated career facts", () => {
  const fixtures = [
    ["Lead A", LEAD_A_STRONG_WEAK_POSITIONING],
    ["Lead B", LEAD_B_WEAK_CV],
    ["Lead C", LEAD_C_STRONG_SENIOR],
  ] as const;

  it.each(fixtures)(
    "%s: every rewrite word came from the original",
    (_name, text) => {
      const { intelligence } = pipelineFor(text);
      const transformation = intelligence.transformation;
      if (!transformation) return;

      expect(
        introducedWords(transformation.current, transformation.proposed),
      ).toEqual([]);
    },
  );

  it.each(fixtures)("%s: no number appears that was not in the source", (_name, text) => {
    const { intelligence, profile } = pipelineFor(text);
    const transformation = intelligence.transformation;
    if (!transformation) return;

    const originals = new Set(
      (transformation.current.match(/\d+(?:[.,]\d+)?/g) ?? []).map(String),
    );
    for (const value of transformation.proposed.match(/\d+(?:[.,]\d+)?/g) ?? []) {
      expect(originals.has(value), `${value} in ${profile.identity.name}`).toBe(
        true,
      );
    }
  });

  it.each(fixtures)("%s: every employer and title traces to the source", (_name, text) => {
    const { profile } = pipelineFor(text);
    const corpus = profile.evidenceCorpus.map(normalizeForMatch).join("\n");

    for (const role of profile.experience) {
      if (role.organization) {
        expect(corpus).toContain(normalizeForMatch(role.organization));
      }
      if (role.title) {
        expect(corpus).toContain(normalizeForMatch(role.title));
      }
    }
  });

  it("catches an invented metric spliced into a rewrite", () => {
    const profile = profileFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const analysis = analyzeCareerPresence(profile);
    const intelligence = generateIntelligence(profile, analysis);

    const tampered = {
      ...intelligence,
      transformation: intelligence.transformation
        ? {
            ...intelligence.transformation,
            proposed: `${intelligence.transformation.proposed}, improving performance by 47%`,
          }
        : null,
    };

    const quality = runQualityGate({
      profile,
      analysis,
      intelligence: tampered,
      hasPreviewUrl: true,
      hasOffer: true,
    });

    expect(quality.status).toBe("needs_review");
    expect(
      quality.issues.some((issue) => issue.code === "no_invented_metrics"),
    ).toBe(true);
  });

  it("catches an invented technology spliced into a rewrite", () => {
    const profile = profileFor(LEAD_B_WEAK_CV);
    const analysis = analyzeCareerPresence(profile);
    const intelligence = generateIntelligence(profile, analysis);

    const tampered = {
      ...intelligence,
      transformation: intelligence.transformation
        ? {
            ...intelligence.transformation,
            proposed: `${intelligence.transformation.proposed} using Kubernetes and Terraform`,
          }
        : null,
    };

    const quality = runQualityGate({
      profile,
      analysis,
      intelligence: tampered,
      hasPreviewUrl: true,
      hasOffer: true,
    });

    expect(
      quality.issues.some((issue) => issue.code === "no_invented_content"),
    ).toBe(true);
  });

  it("catches a seniority level the person never held", () => {
    const profile = profileFor(LEAD_B_WEAK_CV);
    const analysis = analyzeCareerPresence(profile);
    const intelligence = generateIntelligence(profile, analysis);

    const tampered = {
      ...intelligence,
      headline: {
        ...intelligence.headline,
        proposed: "Director of Marketing | Growth",
        components: [
          ...intelligence.headline.components,
          {
            text: "Director",
            evidence: "Director",
            kind: "level" as const,
          },
        ],
      },
    };

    const quality = runQualityGate({
      profile,
      analysis,
      intelligence: tampered,
      hasPreviewUrl: true,
      hasOffer: true,
    });

    expect(quality.status).toBe("needs_review");
    expect(
      quality.issues.some(
        (issue) =>
          issue.code === "headline_level_earned" ||
          issue.code === "headline_evidence_supported",
      ),
    ).toBe(true);
  });

  it("catches placeholder content before it reaches a prospect", () => {
    const profile = profileFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const analysis = analyzeCareerPresence(profile);
    const intelligence = generateIntelligence(profile, analysis);

    const tampered = {
      ...intelligence,
      strongestAdvantage: {
        ...intelligence.strongestAdvantage,
        en: "Your background in [object Object] is unusually strong.",
      },
    };

    const quality = runQualityGate({
      profile,
      analysis,
      intelligence: tampered,
      hasPreviewUrl: true,
      hasOffer: true,
    });

    expect(
      quality.issues.some((issue) => issue.code === "no_placeholder_content"),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Outreach                                                                   */
/* -------------------------------------------------------------------------- */

describe("outreach", () => {
  const BANNED = [
    "i hope this message finds you well",
    "impressive",
    "passionate",
    "leverage",
    "synergy",
    "in today's",
    "act now",
    "limited time",
    "🚀",
    "🔥",
  ];

  it.each([
    ["Lead A", LEAD_A_STRONG_WEAK_POSITIONING],
    ["Lead B", LEAD_B_WEAK_CV],
    ["Lead C", LEAD_C_STRONG_SENIOR],
  ] as const)("%s: reads like a person wrote it", (_name, text) => {
    const { profile, analysis, intelligence } = pipelineFor(text);
    const outreach = generateOutreach({
      profile,
      analysis,
      intelligence,
      previewUrl: "https://example.com/career/abcdefghijklmnop",
      senderName: "Turki",
    });

    for (const message of outreach.messages) {
      const lower = message.body.toLowerCase();
      for (const phrase of BANNED) {
        expect(lower, `${message.channel}: ${phrase}`).not.toContain(phrase);
      }
    }

    // The direct message carries the link and the signature. The connection
    // note deliberately carries neither: it has 300 characters to work with,
    // and a link in a connection request is the thing LinkedIn flags.
    const dm = outreach.messages.find(
      (message) => message.channel === "linkedin_dm",
    );
    expect(dm?.body).toContain("https://example.com/career/");
    expect(dm?.body).toContain("Turki");

    const note = outreach.messages.find(
      (message) => message.channel === "linkedin_connect",
    );
    expect(note?.body).not.toContain("http");
  });

  it("keeps the connection note inside LinkedIn's limit", () => {
    const { profile, analysis, intelligence } = pipelineFor(LEAD_C_STRONG_SENIOR);
    const outreach = generateOutreach({
      profile,
      analysis,
      intelligence,
      previewUrl: "https://example.com/career/abcdefghijklmnop",
    });

    const note = outreach.messages.find(
      (message) => message.channel === "linkedin_connect",
    );
    expect(note).toBeDefined();
    expect(note!.body.length).toBeLessThanOrEqual(300);
  });

  it("never greets someone by an unconfirmed name", () => {
    const profile = buildCareerProfile({
      text: cleanLinkedInPaste(LEAD_A_STRONG_WEAK_POSITIONING).text,
      source: "linkedin_url",
      known: { name: "Faisal Al Harbi", nameConfirmed: false },
    });
    const analysis = analyzeCareerPresence(profile);
    const intelligence = generateIntelligence(profile, analysis);
    const outreach = generateOutreach({
      profile,
      analysis,
      intelligence,
      previewUrl: "https://example.com/career/abcdefghijklmnop",
    });

    for (const message of outreach.messages) {
      expect(message.body).not.toContain("Faisal");
    }
  });

  it("writes a different observation for a different person", () => {
    const a = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const b = pipelineFor(LEAD_B_WEAK_CV);

    const url = "https://example.com/career/abcdefghijklmnop";
    const messageA = generateOutreach({ ...a, previewUrl: url }).messages[0];
    const messageB = generateOutreach({ ...b, previewUrl: url }).messages[0];

    expect(messageA?.body).not.toBe(messageB?.body);
  });
});

/* -------------------------------------------------------------------------- */
/* Conversion scoring                                                         */
/* -------------------------------------------------------------------------- */

describe("lead conversion score", () => {
  const base = () => {
    const { profile, analysis } = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);
    return {
      profile,
      analysis,
      offer: recommendOffer({
        profile,
        analysis,
        cvScore: null,
        purchasedPackages: [],
      }),
      source: "linkedin",
    };
  };

  it("rates an engaged prospect above an untouched one", () => {
    const cold = computeConversionScore({
      ...base(),
      events: [],
      hasPaidOrder: false,
    });

    const engaged = computeConversionScore({
      ...base(),
      events: [
        { type: "preview_opened", createdAt: "2026-08-01T09:00:00Z" },
        { type: "preview_returned", createdAt: "2026-08-03T20:00:00Z" },
        { type: "offer_viewed", createdAt: "2026-08-03T20:02:00Z" },
        { type: "pricing_viewed", createdAt: "2026-08-03T20:03:00Z" },
      ],
      hasPaidOrder: false,
    });

    expect(engaged.score).toBeGreaterThan(cold.score);
    expect(engaged.band).toBe("hot");
    // Every point is attributable.
    expect(
      engaged.reasons.reduce((sum, reason) => sum + reason.points, 0),
    ).toBeGreaterThanOrEqual(engaged.score);
  });

  it("short-circuits to won once they have paid", () => {
    const won = computeConversionScore({
      ...base(),
      events: [],
      hasPaidOrder: true,
    });
    expect(won.band).toBe("won");
    expect(won.score).toBe(100);
  });

  it("penalises a preview that was sent and never opened", () => {
    const ignored = computeConversionScore({
      ...base(),
      events: [{ type: "preview_sent", createdAt: "2026-08-01T09:00:00Z" }],
      hasPaidOrder: false,
    });

    expect(
      ignored.reasons.some((reason) => reason.key === "sent_unopened"),
    ).toBe(true);
  });

  it("derives the funnel stage from what actually happened", () => {
    expect(
      deriveFunnelStage({
        previewStatus: "ready",
        sentAt: null,
        events: [],
        conversionBand: "cold",
        hasPaidOrder: false,
        isLost: false,
      }),
    ).toBe("ready");

    expect(
      deriveFunnelStage({
        previewStatus: "ready",
        sentAt: "2026-08-01T09:00:00Z",
        events: [{ type: "preview_opened" }],
        conversionBand: "warm",
        hasPaidOrder: false,
        isLost: false,
      }),
    ).toBe("opened");

    expect(
      deriveFunnelStage({
        previewStatus: "ready",
        sentAt: "2026-08-01T09:00:00Z",
        events: [{ type: "checkout_started" }],
        conversionBand: "hot",
        hasPaidOrder: false,
        isLost: false,
      }),
    ).toBe("checkout");

    expect(
      deriveFunnelStage({
        previewStatus: "needs_review",
        sentAt: null,
        events: [],
        conversionBand: "cold",
        hasPaidOrder: false,
        isLost: false,
      }),
    ).toBe("needs_review");
  });
});

/* -------------------------------------------------------------------------- */
/* Determinism                                                                */
/* -------------------------------------------------------------------------- */

describe("determinism", () => {
  it("produces the same score and the same statements every time", () => {
    const first = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);
    const second = pipelineFor(LEAD_A_STRONG_WEAK_POSITIONING);

    expect(second.analysis.score).toBe(first.analysis.score);
    expect(second.analysis.gap).toBe(first.analysis.gap);
    expect(second.intelligence.headline.proposed).toBe(
      first.intelligence.headline.proposed,
    );
    expect(second.intelligence.biggestProblem.en).toBe(
      first.intelligence.biggestProblem.en,
    );
  });

  it("gives every dimension an explanation in both languages", () => {
    const { analysis } = pipelineFor(LEAD_B_WEAK_CV);

    expect(analysis.dimensions.length).toBe(8);
    for (const dimension of analysis.dimensions) {
      expect(dimension.reason.length).toBeGreaterThan(20);
      expect(dimension.reasonAr.length).toBeGreaterThan(10);
      expect(dimension.score).toBeLessThanOrEqual(dimension.max);
    }
    expect(
      analysis.dimensions.reduce((sum, dimension) => sum + dimension.max, 0),
    ).toBe(100);
  });
});
