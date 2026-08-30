import { normalizeForMatch } from "../../analysis/text";

import type { CareerProfile } from "../profile";

import { isUsableJobTitle, sanitizeArtifactText } from "../sources/classify";

import { roleDateText } from "./dates";

/**
 * The career map.
 *
 * A person's own history, laid out in the order it happened, ending at the
 * positioning the evidence supports. Its job is not analysis — it is
 * recognition. Someone who has moved from service into supervision into
 * people work usually cannot see the line until it is drawn, and seeing it
 * drawn is what makes the proposed positioning feel earned rather than
 * asserted.
 *
 * The destination node is explicitly labelled as proposed. It is the one
 * place on the page where a reader could mistake a recommendation for a fact
 * about their history, and the shape of the diagram is exactly what would
 * cause the mistake.
 */

export interface CareerStage {
  label: string;
  organization: string | null;
  dateText: string | null;
  startYear: number | null;
}

export interface CareerMap {
  stages: CareerStage[];
  /** The proposed positioning. Always rendered as a proposal, never a stage. */
  destination: string | null;
  /** Real span across the recorded history, when the dates allow it. */
  spanYears: number | null;
  /** True when there are more roles than the map draws. */
  truncated: boolean;
}

const MAX_STAGES = 4;

export function buildCareerMap(
  profile: CareerProfile,
  proposedHeadline: string | null,
): CareerMap {
  const language = profile.language === "ar" ? "ar" : "en";
  // Experience arrives most-recent-first; the map reads the other way.
  const chronological = [...profile.experience].sort((a, b) => {
    if (a.startYear === null && b.startYear === null) return 0;
    if (a.startYear === null) return 1;
    if (b.startYear === null) return -1;
    return a.startYear - b.startYear;
  });

  const stages: CareerStage[] = [];
  const seen = new Set<string>();

  for (const role of chronological) {
    const label = role.title?.trim();
    if (!label) continue;

    // The same guard the proposed headline applies. A career map is a claim
    // about someone's history in the largest type on its section, so a
    // mis-parsed line reads as "we think you were employed as On-site".
    // Drawing a shorter, true map beats drawing a complete, wrong one.
    if (!isUsableJobTitle(label)) continue;

    // Two spells with the same title are one stage in the story, not two.
    const key = normalizeForMatch(label);
    if (seen.has(key)) continue;
    seen.add(key);

    stages.push({
      label: sanitizeArtifactText(label) ?? label,
      organization: sanitizeArtifactText(role.organization),
      dateText: roleDateText(role, language),
      startYear: role.startYear,
    });
  }

  const years = chronological
    .flatMap((role) => [role.startYear, role.endYear])
    .filter((year): year is number => year !== null);

  const spanYears =
    years.length >= 2
      ? Math.max(...years) - Math.min(...years)
      : (profile.inferred.yearsExperience !== null
          ? Math.round(profile.inferred.yearsExperience)
          : null);

  // When there are more distinct stages than the map draws, the *earliest*
  // are dropped rather than the latest: the recent end is the part that
  // supports the proposed positioning.
  const drawn =
    stages.length > MAX_STAGES ? stages.slice(stages.length - MAX_STAGES) : stages;

  return {
    stages: drawn,
    destination: proposedHeadline?.trim() || null,
    spanYears: spanYears !== null && spanYears > 0 ? spanYears : null,
    truncated: stages.length > drawn.length,
  };
}
