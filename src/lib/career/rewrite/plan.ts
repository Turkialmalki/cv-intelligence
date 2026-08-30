import { wordCount } from "../../analysis/text";

import type { CareerProfile } from "../profile";
import type { SectionKind } from "./types";

/**
 * Which parts of a profile get rewritten, and what each one is called.
 *
 * Extracted from the orchestrator because two different modules need to agree
 * on it exactly: the rewriter, which produces a result per section id, and the
 * document builder, which looks results up by that id. If they disagreed about
 * which bullets count or how they are numbered, the symptom would be a CV
 * quietly showing one role's rewritten line under a different role — the worst
 * class of bug this product can have, and an invisible one.
 *
 * So the numbering lives here, once, and both sides import it. This module is
 * deliberately free of `server-only` and of any SDK, so it can be unit tested
 * and used from the artifact layer.
 */

export interface SectionRequest {
  id: string;
  kind: SectionKind;
  /** The person's own wording, verbatim. */
  source: string;
  /** Extra text this section may legitimately draw on. Widens the gate. */
  corpus: string | null;
  /** Proper nouns the rewrite must not silently drop. */
  entities: Array<string | null>;
}

export const SUMMARY_SECTION_ID = "summary";

export function experienceSectionId(
  roleIndex: number,
  bulletIndex: number,
): string {
  return `experience:${roleIndex}:${bulletIndex}`;
}

/**
 * The bullets worth rewriting, in order.
 *
 * Anything under four words is excluded rather than rewritten. "Managed
 * inventory" has nothing in it to tighten, so a rewriter given it has no
 * material to work with except invention — which is exactly the condition
 * under which it invents. Excluding them means they are published as the
 * person wrote them, which is correct and costs nothing.
 *
 * This filter is the definition of a bullet's index. Changing it renumbers
 * every section id, which is why it is a named function rather than an inline
 * `.filter` in two places.
 */
export function usableBullets(bullets: readonly string[]): string[] {
  return bullets
    .map((bullet) => bullet.trim())
    .filter((bullet) => wordCount(bullet) >= 4);
}

/**
 * The opening sentences of a piece of prose.
 *
 * A LinkedIn "About" is not a CV summary. One profile in the live data carries
 * 2,786 characters of it — several paragraphs, a job hunt announcement and a
 * run of activity-feed posts — and putting that at the top of a rebuilt CV
 * would be the single most obvious sign that nobody looked at the document.
 *
 * The gated CV artifact has always trimmed to two sentences for exactly this
 * reason. The full document has to do the same, and it has to do it *before*
 * the rewriter runs rather than after: a model handed three paragraphs returns
 * a summary of three paragraphs, and the containment check would happily pass
 * it because every word came from the source.
 */
export function firstSentences(text: string, count = 2): string {
  const sentences = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!؟?])\s+/)
    .filter(Boolean);
  return sentences.slice(0, count).join(" ").trim();
}

/**
 * The summary, when the person wrote one substantial enough to work on.
 *
 * Returns the trimmed form, which is what both the rewriter and the document
 * builder then treat as the source. Keeping one definition means the published
 * summary and the text it was checked against are the same string.
 */
export function usableSummary(profile: CareerProfile): string | null {
  const about = profile.positioning.about?.trim();
  if (!about || wordCount(about) < 12) return null;

  const trimmed = firstSentences(about);
  // A block with no sentence punctuation at all — a pasted bio, a bullet list
  // — comes back whole. Cap it rather than publish an essay.
  if (!trimmed || trimmed.length > 600) return about.slice(0, 600).trim();
  return trimmed;
}

/**
 * Everything in a profile worth rewriting, as independent units.
 *
 * One unit per bullet rather than one per role: a role's bullets are unrelated
 * claims, and handing a model all of them at once is how a responsibility from
 * one migrates into another.
 */
export function planSections(profile: CareerProfile): SectionRequest[] {
  const plan: SectionRequest[] = [];

  const summary = usableSummary(profile);
  if (summary) {
    plan.push({
      id: SUMMARY_SECTION_ID,
      kind: "summary",
      source: summary,
      /*
       * A summary may legitimately name an employer, a skill or a domain
       * stated elsewhere on the same profile — that is what a summary is for.
       * Widening the corpus here rather than relaxing the containment rule
       * keeps the guarantee exact: still nothing from outside the person's own
       * record, just more of that record in scope for this one section.
       */
      corpus: [
        profile.identity.currentTitle,
        ...profile.experience.flatMap((role) => [role.title, role.organization]),
        ...profile.skills.slice(0, 25).map((skill) => skill.name),
        ...profile.inferred.careerThemes,
      ]
        .filter(Boolean)
        .join(", "),
      entities: [],
    });
  }

  profile.experience.forEach((role, roleIndex) => {
    usableBullets(role.bullets).forEach((bullet, bulletIndex) => {
      plan.push({
        id: experienceSectionId(roleIndex, bulletIndex),
        kind: "experience",
        source: bullet,
        corpus: null,
        // The employer and the title are the facts most worth losing sleep
        // over: a rewrite that drops one reads perfectly and is wrong.
        entities: [role.organization, role.title],
      });
    });
  });

  return plan;
}
