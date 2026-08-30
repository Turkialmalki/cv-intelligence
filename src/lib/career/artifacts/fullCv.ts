import { isGenericSkill } from "../../analysis/signals";

import type { CareerProfile } from "../profile";
import type { RewriteReport } from "../rewrite/types";
import {
  SUMMARY_SECTION_ID,
  experienceSectionId,
  usableBullets,
  usableSummary,
} from "../rewrite/plan";
import { dropIfDuplicate, isUsableJobTitle, sanitizeArtifactText } from "../sources/classify";

import type { CVCertification, CVEducation } from "./cv";
import { splitEducation } from "./cv";
import { roleDateText } from "./dates";

/**
 * The whole rebuilt CV, for the person to read.
 *
 * ## Why this exists next to `cv.ts` rather than replacing it
 *
 * `CVDocument` draws the commercial line between *structure* and *rewriting*:
 * it shows one role's rewritten bullets and withholds the rest, so the
 * rewriting itself is the thing being sold and is never serialised.
 *
 * This document draws the line somewhere else, on purpose. Everything is
 * rendered — every role, every bullet, rewritten — because a person who can
 * see their own CV made visibly better has a reason to buy that a locked box
 * never gives them. What they cannot do is *get it out*: no selection, no
 * copy, no download, no export. The paywall moved from the content to the
 * extraction.
 *
 * Both models are legitimate and they are not interchangeable, so both
 * documents exist and each page picks one. Deleting `cv.ts` and pointing
 * everything here would silently publish paid rewriting on every surface that
 * still assumes the old contract.
 *
 * ## What is still withheld
 *
 * The export-ready serialisation. `renderExportText` produces a clean,
 * paste-ready document and is never called on the free path — the browser
 * receives a structure to render, not a blob to copy. That difference is the
 * product, and it is enforced at the endpoint rather than in the UI.
 *
 * ## What is never here
 *
 * The same rule as `cv.ts`: no email, no phone, no address, no photo. The
 * profile does not carry them and this file will not invent them.
 */

export interface FullCVBullet {
  text: string;
  /** True when the text differs from the person's own wording. */
  rewritten: boolean;
  /**
   * Whether a model or the deterministic rewriter produced it.
   *
   * Carried so the operator can audit a document at a glance. Not rendered.
   */
  origin: "model" | "deterministic" | "source";
}

export interface FullCVRole {
  title: string | null;
  organization: string | null;
  location: string | null;
  dateText: string | null;
  isCurrent: boolean;
  bullets: FullCVBullet[];
}

export interface FullCVDocument {
  language: "en" | "ar";
  dir: "ltr" | "rtl";

  name: string | null;
  headline: string | null;
  contact: string[];

  summary: string | null;
  summarySource: "profile" | "assembled" | null;

  /** Every role, with every usable bullet. Nothing held back. */
  experience: FullCVRole[];

  skills: string[];
  education: CVEducation[];
  certifications: CVCertification[];
  achievements: string[];

  /**
   * True when every published line passed the grounding gate.
   *
   * A document with this false is not shown to the person it describes — it
   * goes to review instead. The flag travels with the document so no caller
   * has to remember to check the report separately.
   */
  grounded: boolean;

  /** Operator-only. Facts a real CV needs that the source never supplied. */
  needsConfirmation: string[];
}

/**
 * Assembles the document from the profile and the rewrite report.
 *
 * The report is looked up by section id rather than by position, and a section
 * with no entry falls back to the person's own wording. That means a partial
 * rewrite — a model outage halfway through, a handful of refusals — produces a
 * complete CV in the person's own words rather than a document with holes.
 */
export function buildFullCVDocument(
  profile: CareerProfile,
  proposedHeadline: string | null,
  rewrite: RewriteReport,
): FullCVDocument {
  const language = profile.language === "ar" ? "ar" : "en";
  const dir = language === "ar" ? "rtl" : "ltr";

  const bySection = new Map(
    rewrite.sections.map((section) => [section.id, section]),
  );

  const summarySection = bySection.get(SUMMARY_SECTION_ID);
  /*
   * The same trimmed source the rewriter was given, never the raw `about`.
   *
   * A LinkedIn About runs to several paragraphs and, on at least one live
   * profile, a wall of activity-feed posts. `usableSummary` is the single
   * definition of how much of it belongs on a CV, and reaching past it here
   * would publish the untrimmed blob whenever the rewrite was skipped —
   * exactly the case where nobody is looking.
   */
  const ownSummary = usableSummary(profile);

  const experience: FullCVRole[] = profile.experience.map((role, roleIndex) => ({
    title: isUsableJobTitle(role.title) ? sanitizeArtifactText(role.title) : null,
    organization: dropIfDuplicate(
      sanitizeArtifactText(role.organization),
      role.title,
    ),
    location: sanitizeArtifactText(role.location),
    dateText: roleDateText(role, language),
    isCurrent: role.isCurrent,
    bullets: usableBullets(role.bullets).map((original, bulletIndex) => {
      const section = bySection.get(experienceSectionId(roleIndex, bulletIndex));
      // No section means the rewriter never saw this bullet. Publishing the
      // person's own line is always safe; publishing nothing is not.
      if (!section) {
        return { text: original, rewritten: false, origin: "source" as const };
      }
      return {
        text: section.proposed,
        rewritten: section.proposed !== section.source,
        origin: section.origin,
      };
    }),
  }));

  const meaningfulSkills = profile.skills
    .filter((skill) => !isGenericSkill(skill.name))
    .sort((a, b) => b.mentions - a.mentions)
    .map((skill) => sanitizeArtifactText(skill.name))
    .filter((name): name is string => Boolean(name));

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
    headline: dropIfDuplicate(
      sanitizeArtifactText(proposedHeadline ?? profile.identity.currentTitle),
      profile.identity.name,
    ),
    contact: [profile.identity.location].filter(
      (entry): entry is string => Boolean(entry?.trim()),
    ),
    summary: summarySection?.proposed ?? ownSummary,
    summarySource: summarySection || ownSummary ? "profile" : null,
    experience,
    skills: meaningfulSkills,
    education: profile.education.map(splitEducation),
    certifications: profile.certifications
      .map((entry) => ({
        name: sanitizeArtifactText(entry.name),
        issuer: entry.issuer,
        year: entry.year,
      }))
      .filter((entry): entry is CVCertification => Boolean(entry.name)),
    achievements: profile.achievements.map((entry) => entry.text),
    grounded: !rewrite.needsReview,
    needsConfirmation,
  };
}

/**
 * The clean, paste-ready serialisation. **Paid.**
 *
 * This is the thing being sold, and it is the reason the free preview can show
 * everything: what the browser gets is a structure it renders into separate
 * nodes with selection disabled, and what a buyer gets is this — one
 * contiguous document they can drop into Word.
 *
 * There is no code path from a free request to this function. It is called by
 * the export endpoint, after that endpoint has checked settled orders. Keeping
 * it out of the client bundle is not sufficient on its own and is not the
 * mechanism; the server-side check is. This is only ever the second line.
 */
export function renderExportText(document: FullCVDocument): string {
  const out: string[] = [];
  const rule = () => out.push("");

  if (document.name) out.push(document.name.toUpperCase());
  if (document.headline) out.push(document.headline);
  if (document.contact.length > 0) out.push(document.contact.join(" · "));
  rule();

  const heading = (en: string, ar: string) =>
    document.language === "ar" ? ar : en;

  if (document.summary) {
    out.push(heading("PROFESSIONAL SUMMARY", "الملخص المهني"));
    out.push(document.summary);
    rule();
  }

  if (document.experience.length > 0) {
    out.push(heading("EXPERIENCE", "الخبرة العملية"));
    for (const role of document.experience) {
      const header = [role.title, role.organization, role.location]
        .filter(Boolean)
        .join(" — ");
      out.push("");
      out.push(header || heading("Role", "دور"));
      if (role.dateText) out.push(role.dateText);
      for (const bullet of role.bullets) out.push(`- ${bullet.text}`);
    }
    rule();
  }

  if (document.skills.length > 0) {
    out.push(heading("SKILLS", "المهارات"));
    out.push(document.skills.join(", "));
    rule();
  }

  if (document.education.length > 0) {
    out.push(heading("EDUCATION", "التعليم"));
    for (const entry of document.education) {
      out.push(
        [entry.credential, entry.institution, entry.year]
          .filter(Boolean)
          .join(" — "),
      );
    }
    rule();
  }

  if (document.certifications.length > 0) {
    out.push(heading("CERTIFICATIONS", "الشهادات"));
    for (const entry of document.certifications) {
      out.push([entry.name, entry.issuer, entry.year].filter(Boolean).join(" — "));
    }
    rule();
  }

  if (document.achievements.length > 0) {
    out.push(heading("ACHIEVEMENTS", "الإنجازات"));
    for (const entry of document.achievements) out.push(`- ${entry}`);
    rule();
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
