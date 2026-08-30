import type { CareerProfile } from "../profile";
import { normalizeForMatch } from "../../analysis/text";

/**
 * Which visual language this person's artifacts should speak.
 *
 * The reason this exists is commercial rather than decorative: a portfolio
 * concept that looks identical for a CFO and for a motion designer tells the
 * reader the page was generated, and the whole value of the preview is that
 * it does not look generated. The persona is derived from evidence the
 * profile already carries — the themes their own vocabulary produced, the
 * titles they have actually held — so it varies for the same reason their
 * careers do.
 *
 * It changes presentation only. No persona ever adds, removes or reworries a
 * fact; the same CVDocument renders under any of them.
 */

export const PERSONAS = [
  "executive",
  "technology",
  "creative",
  "business",
  "operations",
  "graduate",
] as const;

export type Persona = (typeof PERSONAS)[number];

export interface PersonaStyle {
  id: Persona;
  /** Portfolio hero treatment. */
  layout: "stacked" | "split" | "editorial" | "gallery";
  /** Which accent ramp the artifacts paint in. */
  accent: "indigo" | "slate" | "violet" | "teal" | "amber";
  /** Display face for the portfolio + CV name block. */
  display: "serif" | "sans" | "grotesk";
  /** Section order for the portfolio concept. */
  sections: ReadonlyArray<"experience" | "work" | "highlights" | "skills" | "education" | "contact">;
}

export const PERSONA_STYLES: Record<Persona, PersonaStyle> = {
  executive: {
    id: "executive",
    layout: "editorial",
    accent: "slate",
    display: "serif",
    sections: ["highlights", "experience", "education", "contact"],
  },
  technology: {
    id: "technology",
    layout: "split",
    accent: "indigo",
    display: "grotesk",
    sections: ["skills", "experience", "work", "contact"],
  },
  creative: {
    id: "creative",
    layout: "gallery",
    accent: "violet",
    display: "serif",
    sections: ["work", "highlights", "experience", "contact"],
  },
  business: {
    id: "business",
    layout: "stacked",
    accent: "indigo",
    display: "sans",
    sections: ["highlights", "experience", "skills", "contact"],
  },
  operations: {
    id: "operations",
    layout: "stacked",
    accent: "teal",
    display: "sans",
    sections: ["experience", "highlights", "skills", "contact"],
  },
  graduate: {
    id: "graduate",
    layout: "split",
    accent: "amber",
    display: "sans",
    sections: ["education", "skills", "experience", "contact"],
  },
};

/** Themes that map straight onto a persona, strongest signal first. */
const THEME_PERSONA: ReadonlyArray<{ theme: string; persona: Persona }> = [
  { theme: "Software engineering", persona: "technology" },
  { theme: "Data & analytics", persona: "technology" },
  { theme: "Cybersecurity", persona: "technology" },
  { theme: "Product management", persona: "technology" },
  { theme: "Design & user experience", persona: "creative" },
  { theme: "Marketing & growth", persona: "creative" },
  { theme: "Operations & service delivery", persona: "operations" },
  { theme: "Logistics & supply chain", persona: "operations" },
  { theme: "HR & talent", persona: "business" },
  { theme: "Finance & accounting", persona: "business" },
  { theme: "Sales & business development", persona: "business" },
];

/**
 * Phrases long enough that a substring match is safe.
 */
const EXECUTIVE_TITLE_PHRASES = [
  "chief",
  "vice president",
  "director",
  "head of",
  "general manager",
  "managing partner",
];

/**
 * Acronyms, which must match as whole tokens.
 *
 * Substring matching these is not a nitpick: "coordinator" contains "coo",
 * so a Marketing Coordinator was being handed the executive treatment — the
 * same failure `intelligence.ts` documents for "soc" inside "Social Media".
 * A wrongly promoted persona is a visible lie about seniority, which is the
 * one thing the artifacts must never tell.
 */
const EXECUTIVE_TITLE_ACRONYMS = ["ceo", "cto", "cfo", "coo", "cio", "cmo", "vp"];

/**
 * Executive standing is read from titles only, never from tenure.
 *
 * Twenty years of individual contribution is depth, not seniority, and
 * dressing it as an executive artifact is exactly the kind of flattery the
 * person reading it would catch first.
 */
function hasHeldExecutiveTitle(profile: CareerProfile): boolean {
  const titles = [
    profile.identity.currentTitle,
    ...profile.experience.map((role) => role.title),
  ]
    .filter((title): title is string => Boolean(title?.trim()))
    .map(normalizeForMatch);

  return titles.some((title) => {
    if (
      EXECUTIVE_TITLE_PHRASES.some((term) =>
        title.includes(normalizeForMatch(term)),
      )
    ) {
      return true;
    }
    const tokens = new Set(title.split(/[^a-z0-9]+/).filter(Boolean));
    return EXECUTIVE_TITLE_ACRONYMS.some((term) => tokens.has(term));
  });
}

export function detectPersona(profile: CareerProfile): Persona {
  const years = profile.inferred.yearsExperience ?? 0;
  const roleCount = profile.experience.length;

  // Someone with no real work history yet gets the graduate treatment, which
  // leads with education rather than pretending a thin experience section is
  // the strongest thing they have.
  if (roleCount === 0 || (years < 2 && profile.education.length > 0)) {
    return "graduate";
  }

  if (
    hasHeldExecutiveTitle(profile) &&
    (profile.inferred.seniority === "executive" ||
      profile.inferred.seniority === "lead" ||
      years >= 10)
  ) {
    return "executive";
  }

  for (const theme of profile.inferred.careerThemes) {
    const match = THEME_PERSONA.find((entry) => entry.theme === theme);
    if (match) return match.persona;
  }

  return "business";
}

export function styleFor(profile: CareerProfile): PersonaStyle {
  return PERSONA_STYLES[detectPersona(profile)];
}
