import { normalizeCV, parseDateRange, type CVDocument } from "../analysis/normalize";
import { detectSeniority, hasMetric } from "../analysis/signals";
import { normalizeForMatch, wordCount } from "../analysis/text";

import {
  emptyProfile,
  type CareerProfile,
  type Certification,
  type Education,
  type EvidenceSource,
  type Experience,
  type ProfileEvidence,
  type Project,
  type Seniority,
  type Skill,
} from "./profile";
import { firstNameOf } from "./linkedin";
import { EMPLOYMENT_TYPES } from "./sources/linkedinPaste";
import { detectThemes } from "./themes";

/**
 * Source text → CareerProfile.
 *
 * Every adapter that has text ends up here: a parsed CV, a pasted LinkedIn
 * profile, an existing customer's stored document. The CV normaliser does the
 * heavy structural work — it already knows how to find sections, stitch
 * wrapped lines, read Hijri dates and survive two-column layouts — and this
 * module reshapes its output into the canonical profile while recording where
 * every field came from.
 *
 * Nothing here paraphrases. Bullets, headlines and summaries are carried
 * across verbatim; improving the wording is the intelligence layer's job, and
 * keeping the two apart is what lets the quality gate check a rewrite against
 * an untouched original.
 */

export interface NormalizeProfileInput {
  text: string;
  /** Which adapter produced the text. Becomes the provenance of every field. */
  source: EvidenceSource;
  /** Facts the operator supplied directly, which outrank anything parsed. */
  known?: {
    name?: string | null;
    nameConfirmed?: boolean;
    headline?: string | null;
    location?: string | null;
    targetRole?: string | null;
  };
  parserPageCount?: number | null;
}

export function buildCareerProfile(
  input: NormalizeProfileInput,
): CareerProfile {
  const doc = normalizeCV(input.text, {
    parserPageCount: input.parserPageCount ?? null,
  });
  const profile = emptyProfile();
  const evidence: ProfileEvidence[] = [];

  const record = (
    field: string,
    quote: string | null,
    confidence = 1,
    source: EvidenceSource = input.source,
  ) => {
    evidence.push({ field, source, quote, confidence });
  };

  /* ---------------------------------------------------------------- */
  /* Identity                                                         */
  /* ---------------------------------------------------------------- */

  const knownName = input.known?.name?.trim() || null;
  const parsedName = doc.contact.nameConfident ? doc.contact.name : null;
  const name = knownName ?? parsedName;

  profile.identity.name = name;
  profile.identity.firstName = name ? firstNameOf(name) : null;
  // Confirmed when a person typed it, or when the document stated it
  // unambiguously in its first lines. A name guessed from a URL slug arrives
  // as `known.nameConfirmed: false` and stays unconfirmed.
  profile.identity.nameConfirmed = knownName
    ? (input.known?.nameConfirmed ?? true)
    : parsedName !== null;

  if (name) {
    record("identity.name", name, profile.identity.nameConfirmed ? 1 : 0.5);
  }

  const location = input.known?.location?.trim() || doc.contact.location;
  if (location) {
    profile.identity.location = location;
    record("identity.location", location, 0.9);
  }

  /* ---------------------------------------------------------------- */
  /* Experience                                                       */
  /* ---------------------------------------------------------------- */

  profile.experience = doc.experience.map((entry, index) => {
    const parts = splitRoleHeader(entry.headerLine);
    const experience: Experience = {
      title: parts.title,
      organization: parts.organization,
      location: parts.location,
      startYear: entry.dateRange?.startYear ?? null,
      endYear: entry.dateRange?.endYear ?? null,
      isCurrent: entry.dateRange?.isCurrent ?? false,
      bullets: entry.bullets.map((bullet) => bullet.trim()).filter(Boolean),
      rawDateText: entry.dateRange?.raw ?? null,
    };

    if (experience.title) {
      record(`experience.${index}.title`, entry.headerLine, 0.85);
    }
    if (experience.organization) {
      record(`experience.${index}.organization`, entry.headerLine, 0.85);
    }
    if (entry.dateRange) {
      record(`experience.${index}.dates`, entry.dateRange.raw, 0.9);
    }
    for (const bullet of experience.bullets) {
      record(`experience.${index}.bullets`, bullet, 1);
    }

    return experience;
  });

  const current =
    profile.experience.find((role) => role.isCurrent) ?? profile.experience[0];
  if (current?.title) {
    profile.identity.currentTitle = current.title;
    record("identity.currentTitle", current.title, 0.85);
  }

  /* ---------------------------------------------------------------- */
  /* Positioning                                                      */
  /* ---------------------------------------------------------------- */

  const headline = input.known?.headline?.trim() || detectHeadline(doc);
  if (headline) {
    profile.positioning.headline = headline;
    record("positioning.headline", headline, 1);
  }

  const about = doc.sectionMap.get("summary")?.text.trim() ?? null;
  if (about) {
    profile.positioning.about = about;
    record("positioning.about", about, 1);
  }

  /* ---------------------------------------------------------------- */
  /* Education, certifications, projects, skills                      */
  /* ---------------------------------------------------------------- */

  profile.education = buildEducation(doc);
  profile.education.forEach((entry, index) => {
    record(`education.${index}`, entry.raw, 0.9);
  });

  profile.certifications = buildCertifications(doc);
  profile.certifications.forEach((entry, index) => {
    record(`certifications.${index}`, entry.name, 0.9);
  });

  profile.projects = buildProjects(doc);
  profile.projects.forEach((entry, index) => {
    record(`projects.${index}`, entry.name, 0.9);
  });

  profile.skills = buildSkills(doc);
  for (const skill of profile.skills) {
    record("skills", skill.name, 1);
  }

  /* ---------------------------------------------------------------- */
  /* Achievements                                                     */
  /* ---------------------------------------------------------------- */

  profile.achievements = buildAchievements(profile.experience, doc);
  profile.achievements.forEach((achievement, index) => {
    record(`achievements.${index}`, achievement.text, 1);
  });

  /* ---------------------------------------------------------------- */
  /* Inference — labelled as such, always                             */
  /* ---------------------------------------------------------------- */

  const corpus = buildCorpus(doc, profile);
  profile.evidenceCorpus = corpus;
  profile.language = doc.language;

  const years = estimateYears(profile.experience);
  if (years !== null) {
    profile.inferred.yearsExperience = years;
    record("inferred.yearsExperience", null, 0.7, "ai_inference");
  }

  profile.inferred.seniority = inferSeniority(profile, years);
  if (profile.inferred.seniority !== "unknown") {
    record("inferred.seniority", null, 0.7, "ai_inference");
  }

  // Themes describe the person's *field*, so they are detected from the
  // lines that describe their work — not from the whole document.
  //
  // `evidenceCorpus` deliberately stays broad: the quality gate checks every
  // generated claim against it, and narrowing it would weaken the one
  // mechanism that stops fabrication. But feeding the same broad set to the
  // theme detector meant a university name and a degree line put "Education"
  // forward as a customer-service professional's career domain, and any
  // activity-feed text that survives cleaning votes on her field too.
  const themes = detectThemes(buildThemeCorpus(profile));
  profile.inferred.careerThemes = themes.map((hit) => hit.theme.en);
  for (const hit of themes) {
    // The matched terms are the person's own vocabulary, so the theme is
    // evidence-backed even though naming it is an inference.
    record("inferred.careerThemes", hit.matched.slice(0, 4).join(", "), 0.8, "ai_inference");
  }

  profile.inferred.probableTargetRoles = inferTargetRoles(
    profile,
    input.known?.targetRole ?? null,
  );
  if (input.known?.targetRole) {
    record("inferred.probableTargetRoles", input.known.targetRole, 1, "manual");
  } else if (profile.inferred.probableTargetRoles.length > 0) {
    record("inferred.probableTargetRoles", null, 0.6, "ai_inference");
  }

  profile.identity.industry = themes[0]?.theme.en ?? null;

  profile.provenance = evidence;
  return profile;
}

/* -------------------------------------------------------------------------- */
/* Role headers                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Organisation markers. Deliberately the same vocabulary the CV normaliser
 * uses to decide a line is a role header, so the two cannot disagree about
 * what an employer looks like.
 */
const ORG_MARKERS = [
  "ltd", "llc", "inc", "co.", "company", "corp", "group", "bank", "holding",
  "technologies", "solutions", "consulting", "services", "university",
  "college", "institute", "authority", "ministry", "agency", "foundation",
  "شركة", "مؤسسة", "بنك", "مجموعة", "جامعة", "معهد", "كلية", "هيئة", "وزارة",
  "مركز", "مستشفى",
];

const PLACE_MARKERS = [
  "riyadh", "jeddah", "dammam", "khobar", "makkah", "madinah", "dubai",
  "abu dhabi", "doha", "kuwait", "manama", "muscat", "cairo", "amman",
  "remote", "saudi", "ksa", "uae", "qatar", "bahrain", "oman", "egypt",
  "الرياض", "جدة", "الدمام", "الخبر", "مكة", "المدينة", "دبي", "الدوحة",
  "عن بعد", "السعودية",
];

const ROLE_MARKERS = [
  "manager", "engineer", "developer", "analyst", "specialist", "director",
  "officer", "lead", "head", "supervisor", "consultant", "coordinator",
  "designer", "architect", "administrator", "executive", "accountant",
  "assistant", "associate", "intern", "president", "founder", "owner",
  "مدير", "مهندس", "مطور", "محلل", "أخصائي", "اخصائي", "مشرف", "مستشار",
  "منسق", "مصمم", "محاسب", "مساعد", "رئيس", "مؤسس",
];

interface RoleHeaderParts {
  title: string | null;
  organization: string | null;
  location: string | null;
}

/**
 * Splits "Acme Group — Riyadh — Senior Engineer — Jan 2022 - Present" into
 * its parts.
 *
 * Classification is by marker, not by position, because the order varies
 * between CVs and between LinkedIn's own export formats. A part that matches
 * nothing becomes the title only if no better candidate exists — an unlabelled
 * fragment is far more often a role than an employer, and calling an employer
 * a job title on the preview is the more embarrassing of the two mistakes.
 */
export function splitRoleHeader(header: string): RoleHeaderParts {
  const parts = header
    .split(/\s*(?:—|–|\||•|·|,|\/{1,2}|\bat\b|\bلدى\b)\s*/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 1);

  let title: string | null = null;
  let organization: string | null = null;
  let location: string | null = null;
  const unclassified: string[] = [];

  for (const part of parts) {
    const normalized = normalizeForMatch(part);
    if (parseDateRange(part) !== null) continue;
    // Defence in depth: the paste cleanup already drops these, but a CV or a
    // vendor payload can carry one, and "Full-time" is never a job title or
    // an employer.
    if (EMPLOYMENT_TYPES.has(normalized)) continue;

    if (!organization && ORG_MARKERS.some((m) => normalized.includes(normalizeForMatch(m)))) {
      organization = part;
      continue;
    }
    if (!location && PLACE_MARKERS.some((m) => normalized === normalizeForMatch(m) || normalized.includes(normalizeForMatch(m)))) {
      location = part;
      continue;
    }
    if (!title && ROLE_MARKERS.some((m) => normalized.includes(normalizeForMatch(m)))) {
      title = part;
      continue;
    }
    unclassified.push(part);
  }

  if (!title && unclassified.length > 0) {
    title = unclassified.shift() ?? null;
  }
  if (!organization && unclassified.length > 0) {
    organization = unclassified.shift() ?? null;
  }

  return { title, organization, location };
}

/* -------------------------------------------------------------------------- */
/* Field builders                                                             */
/* -------------------------------------------------------------------------- */

/**
 * The headline — the one line under the name.
 *
 * A CV rarely labels it, so it is taken from the line following the name when
 * that line reads like a professional title rather than contact details. On a
 * pasted LinkedIn profile it is usually exactly that line, which is why this
 * is worth doing rather than leaving the field empty: the headline is the
 * single most valuable thing the preview transforms.
 */
function detectHeadline(doc: CVDocument): string | null {
  const explicit = doc.sectionMap.get("summary");
  const head = doc.lines.slice(0, 8);

  for (const line of head) {
    const text = line.text.trim();
    if (!text || text.length > 140) continue;
    if (text === doc.contact.name) continue;
    if (/[@]|https?:\/\/|www\./i.test(text)) continue;
    if (/\d{4}/.test(text)) continue;
    if (line.section !== null && line.section !== "summary") continue;
    const words = wordCount(text);
    if (words < 2 || words > 20) continue;
    // A headline names a role or a specialism; a sentence of prose does not.
    const normalized = normalizeForMatch(text);
    const roleish = ROLE_MARKERS.some((m) => normalized.includes(normalizeForMatch(m)));
    if (roleish || text.includes("|") || text.includes("•")) return text;
  }

  // Failing that, the first sentence of a summary is a serviceable stand-in
  // and is still the person's own wording.
  const summary = explicit?.text.trim();
  if (summary) {
    const first = summary.split(/(?<=[.!؟?])\s+/)[0]?.trim();
    if (first && wordCount(first) >= 3 && first.length <= 160) return first;
  }

  return null;
}

const YEAR_IN_TEXT = /\b(19[7-9]\d|20[0-4]\d)\b/;

function buildEducation(doc: CVDocument): Education[] {
  const section = doc.sectionMap.get("education");
  if (!section) return [];

  return section.lines
    .map((line) => line.text.trim())
    .filter((text) => text.length >= 4)
    .slice(0, 8)
    .map((raw) => {
      const yearMatch = raw.match(YEAR_IN_TEXT);
      const normalized = normalizeForMatch(raw);
      const institutional = ORG_MARKERS.find((marker) =>
        normalized.includes(normalizeForMatch(marker)),
      );
      return {
        credential: institutional ? null : raw.replace(YEAR_IN_TEXT, "").trim() || null,
        institution: institutional ? raw.replace(YEAR_IN_TEXT, "").trim() : null,
        year: yearMatch?.[1] ? Number(yearMatch[1]) : null,
        raw,
      };
    });
}

function buildCertifications(doc: CVDocument): Certification[] {
  const section = doc.sectionMap.get("certifications");
  if (!section) return [];

  return section.lines
    .map((line) => line.text.trim())
    .filter((text) => text.length >= 3 && text.length <= 160)
    .slice(0, 12)
    .map((raw) => {
      const yearMatch = raw.match(YEAR_IN_TEXT);
      return {
        name: raw.replace(YEAR_IN_TEXT, "").replace(/[-–—,|]\s*$/, "").trim(),
        issuer: null,
        year: yearMatch?.[1] ? Number(yearMatch[1]) : null,
      };
    })
    .filter((certification) => certification.name.length >= 3);
}

function buildProjects(doc: CVDocument): Project[] {
  const section = doc.sectionMap.get("projects");
  if (!section) return [];

  const projects: Project[] = [];
  for (const line of section.lines) {
    const text = line.text.trim();
    if (text.length < 4) continue;

    // "Name: description" is the near-universal shape; otherwise a short line
    // is a name and a long one is a description of the project above it.
    const labelled = text.match(/^(.{3,60}?)\s*[:：-]\s*(\S.*)$/);
    if (labelled?.[1] && labelled[2]) {
      projects.push({ name: labelled[1].trim(), description: labelled[2].trim() });
      continue;
    }

    const previous = projects[projects.length - 1];
    if (wordCount(text) > 10 && previous && !previous.description) {
      previous.description = text;
      continue;
    }
    if (wordCount(text) <= 10) projects.push({ name: text, description: null });
  }

  return projects.slice(0, 8);
}

function buildSkills(doc: CVDocument): Skill[] {
  const counts = new Map<string, { name: string; mentions: number }>();

  for (const skill of doc.skills) {
    const key = normalizeForMatch(skill);
    if (!key) continue;
    const existing = counts.get(key);
    if (existing) existing.mentions += 1;
    else counts.set(key, { name: skill, mentions: 1 });
  }

  // A skill that also appears in the person's described work is better
  // evidenced than one that only appears in a list, and the presence analysis
  // rewards exactly that.
  const body = doc.lines
    .filter((line) => line.section === "experience" || line.section === "projects")
    .map((line) => normalizeForMatch(line.text))
    .join("\n");

  for (const entry of counts.values()) {
    if (body.includes(normalizeForMatch(entry.name))) entry.mentions += 1;
  }

  return [...counts.values()]
    .sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name))
    .slice(0, 40);
}

/**
 * Achievements the person has already written down.
 *
 * Strictly a filter over their own sentences — a bullet either carries a
 * measurable outcome or it does not. Nothing is synthesised, and a bullet
 * without a figure is not upgraded into an "achievement" because it sounds
 * impressive.
 */
function buildAchievements(
  experience: readonly Experience[],
  doc: CVDocument,
): Achievement[] {
  const found: Achievement[] = [];
  const seen = new Set<string>();

  const consider = (text: string, context: string | null) => {
    const trimmed = text.trim();
    if (wordCount(trimmed) < 4) return;
    const key = normalizeForMatch(trimmed);
    if (seen.has(key)) return;
    if (!hasMetric(trimmed)) return;
    seen.add(key);
    found.push({ text: trimmed, quantified: true, context });
  };

  for (const role of experience) {
    for (const bullet of role.bullets) {
      consider(bullet, role.title ?? role.organization);
    }
  }

  // "awards" is the lexicon's name for the section CVs label Achievements,
  // Awards or Accomplishments.
  const awardsSection = doc.sectionMap.get("awards");
  for (const line of awardsSection?.lines ?? []) {
    consider(line.text, "Achievements");
  }

  return found.slice(0, 12);
}

type Achievement = CareerProfile["achievements"][number];

/**
 * Every line of the person's own text, folded.
 *
 * This is the corpus the quality gate checks generated claims against, so it
 * must contain everything the source said and nothing the system inferred.
 */
/**
 * The lines that describe what this person actually does.
 *
 * Their roles, their employers, their own descriptions of the work, their
 * stated skills and headline. Section headings, education records and
 * anything else the document happened to contain are excluded — those say
 * where someone studied, not what field they work in.
 */
function buildThemeCorpus(profile: CareerProfile): string[] {
  const lines = new Set<string>();

  for (const role of profile.experience) {
    if (role.title) lines.add(role.title);
    if (role.organization) lines.add(role.organization);
    for (const bullet of role.bullets) lines.add(bullet);
  }
  if (profile.positioning.headline) lines.add(profile.positioning.headline);
  if (profile.positioning.about) lines.add(profile.positioning.about);
  if (profile.identity.currentTitle) lines.add(profile.identity.currentTitle);
  for (const skill of profile.skills) lines.add(skill.name);

  return [...lines];
}

function buildCorpus(doc: CVDocument, profile: CareerProfile): string[] {
  const lines = new Set<string>();

  for (const line of doc.lines) {
    const text = line.text.trim();
    if (text) lines.add(text);
  }
  for (const role of profile.experience) {
    if (role.title) lines.add(role.title);
    if (role.organization) lines.add(role.organization);
    for (const bullet of role.bullets) lines.add(bullet);
  }
  if (profile.positioning.headline) lines.add(profile.positioning.headline);
  if (profile.positioning.about) lines.add(profile.positioning.about);
  for (const skill of profile.skills) lines.add(skill.name);

  return [...lines];
}

/* -------------------------------------------------------------------------- */
/* Inference                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Years of experience, from the span between the earliest start and the
 * latest end.
 *
 * A span, not a sum: summing overlapping roles double-counts someone who held
 * two positions at once, and the resulting inflated figure is exactly the
 * kind of unearned claim this product must not make.
 */
export function estimateYears(
  experience: readonly Experience[],
  now: Date = new Date(),
): number | null {
  const starts = experience
    .map((role) => role.startYear)
    .filter((year): year is number => year !== null);
  if (starts.length === 0) return null;

  const earliest = Math.min(...starts);
  const currentYear = now.getFullYear();

  const ends = experience
    .map((role) => (role.isCurrent ? currentYear : role.endYear))
    .filter((year): year is number => year !== null);
  const latest = ends.length > 0 ? Math.max(...ends) : currentYear;

  const span = latest - earliest;
  if (span < 0 || span > 55) return null;
  return span;
}

/**
 * Seniority, from stated titles first and tenure only as a tiebreak.
 *
 * Titles are evidence; years are a proxy. Someone with fifteen years of
 * experience who has never held a lead title is not a lead, and telling them
 * they are — then building a headline on it — is precisely the invented
 * seniority §8 rules out.
 */
export function inferSeniority(
  profile: CareerProfile,
  years: number | null,
): Seniority {
  const titles = [
    profile.identity.currentTitle,
    ...profile.experience.map((role) => role.title),
    profile.positioning.headline,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" \n ");

  const detected = detectSeniority(titles);
  if (detected === "executive") return "executive";
  if (detected === "leadership") return "lead";
  if (detected === "senior") return "senior";
  if (detected === "entry") return "entry";

  if (years === null) return "unknown";
  if (years >= 8) return "senior";
  if (years >= 3) return "mid";
  return "entry";
}

/**
 * Roles this person could credibly target next.
 *
 * Built by combining a title they have actually held with a theme their own
 * vocabulary supports — never by promoting them a level. An operator-supplied
 * target role always wins, because it came from the conversation.
 */
export function inferTargetRoles(
  profile: CareerProfile,
  operatorTarget: string | null,
): string[] {
  const roles: string[] = [];
  if (operatorTarget?.trim()) roles.push(operatorTarget.trim());

  const title = profile.identity.currentTitle?.trim();
  if (title && !roles.some((role) => normalizeForMatch(role) === normalizeForMatch(title))) {
    roles.push(title);
  }

  const theme = profile.inferred.careerThemes[0];
  if (title && theme) {
    roles.push(`${title} — ${theme}`);
  }

  return roles.slice(0, 3);
}
