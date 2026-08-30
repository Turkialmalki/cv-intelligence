import { isGenericSkill, isTechnicalSkill } from "../../analysis/signals";
import { normalizeForMatch } from "../../analysis/text";

import type { CareerProfile } from "../profile";
import { themeLabel } from "../themes";

import {
  dropIfDuplicate,
  isUsableJobTitle,
  sanitizeArtifactText,
} from "../sources/classify";

import { roleDateText } from "./dates";
import { PERSONA_STYLES, type Persona, type PersonaStyle } from "./persona";

/**
 * The personal site concept.
 *
 * The strongest differentiator in the preview, because nobody else sending a
 * cold LinkedIn message shows the recipient a website built from their own
 * career. It has to survive the obvious suspicion — that it is a stock
 * template with a name dropped in — which it does by being wrong-looking for
 * anyone else: the hero words are this person's themes, the counts are their
 * real counts, the tagline is their own sentence, and the layout comes from
 * the persona their evidence produced.
 *
 * No photograph is ever generated. Where a portrait would sit, the concept
 * carries a monogram built from their initials.
 */

export interface PortfolioSection {
  id: string;
  label: string;
  labelAr: string;
  count: number;
}

export interface PortfolioConcept {
  language: "en" | "ar";
  profileImageUrl: string | null;
  dir: "ltr" | "rtl";
  persona: Persona;
  style: PersonaStyle;

  name: string | null;
  initials: string | null;
  /** Stable 0–359 hue offset, so two people never get the same monogram. */
  monogramHue: number;

  /** The stacked hero lines. Their domains, in their own evidence's words. */
  roleWords: string[];
  tagline: string | null;
  location: string | null;

  sections: PortfolioSection[];
  highlights: string[];
  /** Real roles, presented as the site's "selected work" strip. */
  selectedWork: Array<{
    title: string | null;
    organization: string | null;
    dateText: string | null;
  }>;
}

function initialsOf(name: string | null): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  const combined = `${first}${last}`.trim();
  return combined.length > 0 ? combined.toUpperCase() : null;
}

/**
 * Deterministic hue from the name, so the same person always gets the same one.
 *
 * Constrained to a blue-through-violet band rather than the full wheel. An
 * unconstrained hash puts roughly a third of names in the yellow-olive-green
 * range, which produces a mustard monogram sitting next to someone's real
 * name on the artifact they are being asked to pay for. The band keeps the
 * variety — no two names in it look alike — while staying inside the palette
 * the rest of the page is painted in.
 */
const HUE_BASE = 205;
const HUE_SPREAD = 85;

function hueFor(seed: string | null): number {
  if (!seed) return 250;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 3600;
  }
  return HUE_BASE + (hash % HUE_SPREAD);
}

/**
 * The three words stacked across the hero.
 *
 * Drawn from career themes first, because those were produced by matching the
 * person's own vocabulary, then topped up from titles they have actually
 * held. Nothing aspirational goes here — this is the line a reader will
 * scan-read as a claim about who the person is.
 */
function buildRoleWords(
  profile: CareerProfile,
  language: "en" | "ar",
): string[] {
  const words: string[] = [];
  const seen = new Set<string>();

  const push = (value: string | null | undefined) => {
    const text = value?.trim();
    if (!text) return;
    const key = normalizeForMatch(text);
    if (key.length === 0 || seen.has(key)) return;
    seen.add(key);
    words.push(text);
  };

  for (const theme of profile.inferred.careerThemes) {
    push(language === "ar" ? themeLabel(theme, "ar") : theme);
    if (words.length >= 3) return words;
  }

  if (isUsableJobTitle(profile.identity.currentTitle)) {
    push(profile.identity.currentTitle);
  }
  for (const role of profile.experience) {
    if (isUsableJobTitle(role.title)) push(role.title);
    if (words.length >= 3) break;
  }

  return words.slice(0, 3);
}

export function buildPortfolioConcept(
  profile: CareerProfile,
  persona: Persona,
): PortfolioConcept {
  const language = profile.language === "ar" ? "ar" : "en";
  const name = profile.identity.nameConfirmed ? profile.identity.name : null;

  const sections: PortfolioSection[] = [];
  const add = (id: string, label: string, labelAr: string, count: number) => {
    if (count > 0) sections.push({ id, label, labelAr, count });
  };

  add("experience", "Experience", "الخبرات", profile.experience.length);
  add("work", "Selected work", "أعمال مختارة", profile.projects.length);
  add("highlights", "Highlights", "أبرز الإنجازات", profile.achievements.length);
  add("skills", "Capabilities", "المهارات", profile.skills.length);
  add("education", "Education", "التعليم", profile.education.length);

  // Their own opening sentence. Never a slogan written for them.
  const about = profile.positioning.about?.trim();
  const tagline = about
    ? (about.split(/(?<=[.!؟?])\s+/)[0]?.trim().slice(0, 150) ?? null)
    : (profile.positioning.headline?.trim().slice(0, 150) ?? null);

  const highlights = profile.skills
    .filter((skill) => !isGenericSkill(skill.name))
    .filter((skill) => isTechnicalSkill(skill.name) || skill.mentions >= 2)
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 6)
    .map((skill) => sanitizeArtifactText(skill.name))
    .filter((name): name is string => Boolean(name));

  return {
    language,
    dir: language === "ar" ? "rtl" : "ltr",
    persona,
    style: PERSONA_STYLES[persona],
    name,
    profileImageUrl: profile.identity.profileImageUrl,
    initials: initialsOf(name),
    monogramHue: hueFor(name ?? profile.identity.currentTitle),
    roleWords: buildRoleWords(profile, language),
    tagline: dropIfDuplicate(sanitizeArtifactText(tagline), name),
    location: profile.identity.location,
    sections,
    highlights,
    selectedWork: profile.experience.slice(0, 3).map((role) => ({
      title: isUsableJobTitle(role.title)
        ? sanitizeArtifactText(role.title)
        : null,
      organization: dropIfDuplicate(
        sanitizeArtifactText(role.organization),
        role.title,
      ),
      dateText: roleDateText(role, language),
    })),
  };
}
