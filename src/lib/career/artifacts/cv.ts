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
import { themeLabel } from "../themes";

/**
 * The CV document the prospect is shown a page of.
 *
 * This is the artifact that closes the sale, because it is the only part of
 * the preview where the person sees the actual deliverable rather than a
 * description of it. Everything in it is theirs: their roles, their
 * employers, their dates, their wording — improved by the same rewriter that
 * runs everywhere else in the product, never replaced by ours.
 *
 * ## What is withheld, and why that shape
 *
 * The commercial line is drawn between *structure* and *rewriting*. Their own
 * job titles, employers and dates are their facts and showing them costs
 * nothing — it is what makes the page read as their CV rather than a
 * template. The rewritten bullets are the work being sold, so beyond the
 * first role they are not sent to the browser at all. A blur applied in CSS
 * over text present in the DOM is a paywall a curious prospect defeats with
 * one keystroke, and this audience is exactly the audience that would.
 *
 * ## What is never here
 *
 * No email, no phone, no address, no photo. The profile does not carry them
 * and this file will not invent them; the renderer leaves the space where
 * they belong and the operator sees them listed under `needsConfirmation`.
 */

export interface CVBullet {
  text: string;
  /** True when the rewriter materially changed the person's own wording. */
  rewritten: boolean;
}

export interface CVRole {
  title: string | null;
  organization: string | null;
  location: string | null;
  dateText: string | null;
  isCurrent: boolean;
  bullets: CVBullet[];
  /** Bullets this role has that were not sent to the browser. */
  withheldBullets: number;
}

export interface CVEducation {
  credential: string | null;
  institution: string | null;
  year: number | null;
}

export interface CVCertification {
  name: string;
  issuer: string | null;
  year: number | null;
}

export interface CVDocument {
  language: "en" | "ar";
  dir: "ltr" | "rtl";

  name: string | null;
  /** The proposed positioning line, not necessarily their current title. */
  headline: string | null;
  /** Only facts the profile actually carries. Usually just a location. */
  contact: string[];

  summary: string | null;
  /** `profile` = their own About. `assembled` = their own facts, restated. */
  summarySource: "profile" | "assembled" | null;

  /** Roles with rewritten bullets attached. Never the full history. */
  experience: CVRole[];
  /** Roles rendered as headers only, with the rewriting withheld. */
  lockedExperience: Array<Omit<CVRole, "bullets" | "withheldBullets">>;

  skills: string[];
  education: CVEducation[];
  certifications: CVCertification[];
  achievements: string[];

  /**
   * Real counts of what the finished document would carry beyond the
   * preview. Used for the lock strip, and honest: if there is nothing more,
   * these are zero and the strip does not claim otherwise.
   */
  remaining: {
    roles: number;
    bullets: number;
    skills: number;
    achievements: number;
  };

  /**
   * Operator-only. Things a real CV needs that the source never supplied, so
   * the gap is escalated to a human instead of being filled in.
   */
  needsConfirmation: string[];
}

/** How many roles get their rewriting shown. One is enough to prove it. */
const VISIBLE_ROLES = 1;
/** How many rewritten bullets that role shows. */
const VISIBLE_BULLETS = 4;
/** Skills on the preview page. */
const VISIBLE_SKILLS = 12;

/**
 * The professional profile paragraph.
 *
 * Their own About, when they wrote one — trimmed to the first two sentences
 * so the CV keeps its shape, never reworded. Failing that, their own facts
 * restated in one line. The distinction is recorded in `summarySource` so the
 * operator can tell at a glance whether they are reading the person's voice
 * or the system's arrangement of the person's facts.
 */
function buildSummary(
  profile: CareerProfile,
  language: "en" | "ar",
): { text: string | null; source: CVDocument["summarySource"] } {
  const about = profile.positioning.about?.trim();

  if (about && wordCount(about) >= 12) {
    const sentences = about.split(/(?<=[.!؟?])\s+/).filter(Boolean);
    const text = sentences.slice(0, 2).join(" ").trim();
    if (text.length > 0) return { text, source: "profile" };
  }

  // Assemble from facts the profile already asserts. Every clause below is
  // dropped rather than guessed when its fact is missing, which is why this
  // can produce a short line or nothing at all.
  const years = profile.inferred.yearsExperience;
  // The same guard as everywhere else. An assembled summary opening "Al Kharj
  // with 10 years of experience" is the mis-parse restated as prose.
  const title = isUsableJobTitle(profile.identity.currentTitle)
    ? (profile.identity.currentTitle?.trim() ?? null)
    : null;
  const themes = profile.inferred.careerThemes.slice(0, 2);

  if (!title && themes.length === 0) return { text: null, source: null };

  if (language === "ar") {
    const parts: string[] = [];
    if (title) parts.push(title);
    if (years !== null && years >= 1) {
      parts.push(`بخبرة ${Math.round(years)} ${Math.round(years) === 1 ? "سنة" : "سنوات"}`);
    }
    if (themes.length > 0) {
      parts.push(
        `في ${themes.map((theme) => themeLabel(theme, "ar")).join(" و")}`,
      );
    }
    return { text: `${parts.join(" ")}.`, source: "assembled" };
  }

  const parts: string[] = [];
  if (title) parts.push(title);
  if (years !== null && years >= 1) {
    const rounded = Math.round(years);
    parts.push(`with ${rounded} ${rounded === 1 ? "year" : "years"} of experience`);
  }
  if (themes.length > 0) {
    parts.push(`across ${themes.map((theme) => theme.toLowerCase()).join(" and ")}`);
  }

  return { text: `${parts.join(" ")}.`, source: "assembled" };
}

function buildBullets(
  role: CareerProfile["experience"][number],
  language: "en" | "ar",
  limit: number,
): { bullets: CVBullet[]; withheld: number } {
  const usable = role.bullets
    .map((bullet) => bullet.trim())
    .filter((bullet) => wordCount(bullet) >= 4);

  const bullets = usable.slice(0, limit).map((original) => {
    const result = rewriteBullet(original, language);
    const changed = result.changed && !sameWords(result.text, original);
    return { text: changed ? result.text : original, rewritten: changed };
  });

  return { bullets, withheld: Math.max(0, usable.length - bullets.length) };
}

/**
 * Splits an education line the paste cleaner joined back into its parts.
 *
 * The cleaner rebuilds an entry as `School — Degree — Dates`, and the
 * normaliser then extracts the start year by deleting it from the string —
 * leaving `King Saud University — Bachelor of Science, Computer Science —  -
 * 2010` sitting in the institution field. Printed verbatim on a CV that is
 * the strongest single piece of evidence that nobody looked at it.
 *
 * This repairs the presentation only; the stored profile is untouched. Parts
 * that are nothing but a date remnant are dropped, and if the line does not
 * carry the separator it is left exactly as it is rather than being guessed
 * at.
 */
export function splitEducation(entry: {
  credential: string | null;
  institution: string | null;
  year: number | null;
}): CVEducation {
  if (entry.credential && entry.institution) {
    const institution = sanitizeArtifactText(entry.institution);
    return {
      institution,
      credential: dropIfDuplicate(
        sanitizeArtifactText(entry.credential),
        institution,
      ),
      year: entry.year,
    };
  }

  const line = (entry.credential ?? entry.institution ?? "").trim();
  const parts = line
    .split(/\s+—\s+/)
    .map((part) => part.trim())
    // A part left holding only years, dashes or separators is a remnant of
    // the date the normaliser already extracted into `year`.
    .filter((part) => part.length > 0 && !/^[\s\d–—-]+$/.test(part));

  if (parts.length === 0) return { ...entry };
  if (parts.length === 1) {
    return {
      credential: sanitizeArtifactText(entry.credential),
      institution: entry.institution ? sanitizeArtifactText(parts[0]) : null,
      year: entry.year,
    };
  }

  // LinkedIn's order: the school first, the qualification second.
  const institution = sanitizeArtifactText(parts[0]);
  const credential = sanitizeArtifactText(parts.slice(1).join(" — "));

  return {
    institution,
    // "Prince Sattam bin Abdulaziz University logo" is the institution plus
    // the alt text of its image; the suffix goes, the institution stays.
    credential: dropIfDuplicate(credential, institution),
    year: entry.year,
  };
}

export function buildCVDocument(
  profile: CareerProfile,
  proposedHeadline: string | null,
): CVDocument {
  const language = profile.language === "ar" ? "ar" : "en";
  const dir = language === "ar" ? "rtl" : "ltr";

  const summary = buildSummary(profile, language);

  const shown = profile.experience.slice(0, VISIBLE_ROLES);
  const withheldRoles = profile.experience.slice(VISIBLE_ROLES);

  let withheldBulletTotal = 0;

  const experience: CVRole[] = shown.map((role) => {
    const { bullets, withheld } = buildBullets(role, language, VISIBLE_BULLETS);
    withheldBulletTotal += withheld;
    return {
      // A title that classifies as a place or a competency is dropped rather
      // than printed. The renderer falls back to the employer, which is
      // truthful; "Al Kharj" in the job-title position of a CV is not.
      title: isUsableJobTitle(role.title)
        ? sanitizeArtifactText(role.title)
        : null,
      // The employer is not printed twice when LinkedIn supplied it as both
      // the role's subtitle and its own line.
      organization: dropIfDuplicate(
        sanitizeArtifactText(role.organization),
        role.title,
      ),
      location: sanitizeArtifactText(role.location),
      dateText: roleDateText(role, language),
      isCurrent: role.isCurrent,
      bullets,
      withheldBullets: withheld,
    };
  });

  const lockedExperience = withheldRoles.map((role) => {
    withheldBulletTotal += role.bullets.filter(
      (bullet) => wordCount(bullet) >= 4,
    ).length;
    return {
      title: isUsableJobTitle(role.title)
        ? sanitizeArtifactText(role.title)
        : null,
      organization: dropIfDuplicate(
        sanitizeArtifactText(role.organization),
        role.title,
      ),
      location: sanitizeArtifactText(role.location),
      dateText: roleDateText(role, language),
      isCurrent: role.isCurrent,
    };
  });

  // Generic skills are dropped from the visible list for the same reason a
  // good CV writer drops them: "Microsoft Office" on a senior profile costs
  // credibility rather than adding a keyword.
  const meaningfulSkills = profile.skills
    .filter((skill) => !isGenericSkill(skill.name))
    .sort((a, b) => b.mentions - a.mentions)
    .map((skill) => skill.name);

  const skills = meaningfulSkills
    .map((name) => sanitizeArtifactText(name))
    .filter((name): name is string => Boolean(name))
    .slice(0, VISIBLE_SKILLS);

  const achievements = profile.achievements
    .filter((entry) => entry.quantified)
    .slice(0, 2)
    .map((entry) => entry.text);

  const needsConfirmation: string[] = [];
  if (!profile.identity.nameConfirmed) needsConfirmation.push("Full name");
  if (!profile.identity.location) needsConfirmation.push("Location");
  needsConfirmation.push("Email address", "Phone number");
  if (profile.education.length === 0) needsConfirmation.push("Education history");
  if (profile.experience.some((role) => role.startYear === null)) {
    needsConfirmation.push("Employment dates");
  }

  return {
    language,
    dir,
    name: profile.identity.nameConfirmed ? profile.identity.name : null,
    // Never the person's name again, three lines under their name.
    headline: dropIfDuplicate(
      sanitizeArtifactText(proposedHeadline ?? profile.identity.currentTitle),
      profile.identity.name,
    ),
    contact: [profile.identity.location].filter(
      (entry): entry is string => Boolean(entry?.trim()),
    ),
    summary: summary.text,
    summarySource: summary.source,
    experience,
    lockedExperience,
    skills,
    education: profile.education.map(splitEducation),
    certifications: profile.certifications
      .map((entry) => ({
        name: sanitizeArtifactText(entry.name),
        issuer: entry.issuer,
        year: entry.year,
      }))
      .filter((entry): entry is CVCertification => Boolean(entry.name)),
    achievements,
    remaining: {
      roles: lockedExperience.length,
      bullets: withheldBulletTotal,
      skills: Math.max(0, meaningfulSkills.length - skills.length),
      achievements: Math.max(0, profile.achievements.length - achievements.length),
    },
    needsConfirmation,
  };
}
