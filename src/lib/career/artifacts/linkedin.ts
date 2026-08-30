import { rewriteBullet } from "../../analysis/rewrite";
import { isGenericSkill } from "../../analysis/signals";
import { sameWords, wordCount } from "../../analysis/text";

import type { CareerProfile } from "../profile";

import {
  dropIfDuplicate,
  isUsableJobTitle,
  sanitizeArtifactText,
} from "../sources/classify";

import { roleDateText } from "./dates";
import type { Persona } from "./persona";

/**
 * The LinkedIn concept.
 *
 * A recommendation rendered as a profile, not a profile. Nothing here touches
 * LinkedIn, nothing is posted, and the preview says so — the value is that
 * the person sees their own headline and their own About sitting in the shape
 * they recognise, which is the only way to make "your LinkedIn could be much
 * stronger" mean anything.
 *
 * The cover is a generated gradient keyed to persona. There is deliberately
 * no face: the profile carries no photo, and rendering a stock or generated
 * person in the frame where their photo belongs would be a lie told in the
 * most visible place on the page. Initials get the space instead.
 */

export interface LinkedInConcept {
  language: "en" | "ar";
  name: string | null;
  /** A real photograph, when the application legitimately has one. */
  profileImageUrl: string | null;
  /** Two letters at most, for the avatar plate. Null when the name is unconfirmed. */
  initials: string | null;
  currentHeadline: string | null;
  proposedHeadline: string;
  location: string | null;

  /** The opening of the About, as it would be rewritten. */
  aboutVisible: string | null;
  /** True when there is materially more About than shown. */
  aboutTruncated: boolean;
  /** Real paragraph count the finished About would carry, when known. */
  aboutRemainingLines: number;

  experience: Array<{
    title: string | null;
    organization: string | null;
    dateText: string | null;
    /** One rewritten line, to show the treatment. */
    line: string | null;
    lineRewritten: boolean;
  }>;

  /** Skills LinkedIn search actually filters on. Their own, ranked. */
  featured: string[];
  persona: Persona;
}

function initialsOf(name: string | null): string | null {
  if (!name) return null;
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return null;
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  const combined = `${first}${last}`.trim();
  return combined.length > 0 ? combined.toUpperCase() : null;
}

export function buildLinkedInConcept(
  profile: CareerProfile,
  proposedHeadline: string,
  persona: Persona,
): LinkedInConcept {
  const language = profile.language === "ar" ? "ar" : "en";
  const name = profile.identity.nameConfirmed ? profile.identity.name : null;

  // The About opening: their sentences, not ours. Two shown, the rest held
  // back — and the count of what is held back is real, so the lock strip is
  // never claiming depth the person does not have.
  const about = profile.positioning.about?.trim() ?? null;
  const sentences = about
    ? about.split(/(?<=[.!؟?])\s+/).map((line) => line.trim()).filter(Boolean)
    : [];
  const aboutVisible = sentences.length > 0 ? sentences.slice(0, 2).join(" ") : null;

  const topRoles = profile.experience.slice(0, 2).map((role) => {
    const candidate = role.bullets
      .map((bullet) => bullet.trim())
      .find((bullet) => wordCount(bullet) >= 5);

    if (!candidate) {
      return {
        title: isUsableJobTitle(role.title)
          ? sanitizeArtifactText(role.title)
          : null,
        organization: dropIfDuplicate(
          sanitizeArtifactText(role.organization),
          role.title,
        ),
        dateText: roleDateText(role, language),
        line: null,
        lineRewritten: false,
      };
    }

    const rewritten = rewriteBullet(candidate, language);
    const changed = rewritten.changed && !sameWords(rewritten.text, candidate);

    return {
      title: isUsableJobTitle(role.title)
        ? sanitizeArtifactText(role.title)
        : null,
      organization: dropIfDuplicate(
        sanitizeArtifactText(role.organization),
        role.title,
      ),
      dateText: roleDateText(role, language),
      line: changed ? rewritten.text : candidate,
      lineRewritten: changed,
    };
  });

  const featured = profile.skills
    .filter((skill) => !isGenericSkill(skill.name))
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 6)
    .map((skill) => sanitizeArtifactText(skill.name))
    .filter((name): name is string => Boolean(name));

  return {
    language,
    name,
    profileImageUrl: profile.identity.profileImageUrl,
    initials: initialsOf(name),
    currentHeadline: dropIfDuplicate(
      sanitizeArtifactText(profile.positioning.headline),
      name,
      proposedHeadline,
    ),
    proposedHeadline,
    location: profile.identity.location,
    aboutVisible,
    aboutTruncated: sentences.length > 2,
    aboutRemainingLines: Math.max(0, sentences.length - 2),
    experience: topRoles,
    featured,
    persona,
  };
}
