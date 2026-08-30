import type { CareerIntelligence } from "../intelligence";
import type { CareerProfile } from "../profile";

import { buildCVDocument, type CVDocument } from "./cv";
import { buildLinkedInConcept, type LinkedInConcept } from "./linkedin";
import { buildCareerMap, type CareerMap } from "./narrative";
import { detectPersona, type Persona } from "./persona";
import { buildPortfolioConcept, type PortfolioConcept } from "./portfolio";

export * from "./cv";
export * from "./linkedin";
export * from "./narrative";
export * from "./persona";
export * from "./portfolio";

/**
 * Everything the preview renders as a visible artifact.
 *
 * Built on the server from the profile and the already-generated
 * intelligence, then handed to the browser as plain data. The profile itself
 * — and with it the evidence corpus — never crosses that line, which is the
 * same rule the rest of the preview follows.
 *
 * These are derived views, not stored state: they are recomputed on each
 * render from the persisted profile, so improving a generator improves every
 * existing preview without a migration.
 */
export interface CareerArtifacts {
  persona: Persona;
  cv: CVDocument;
  linkedin: LinkedInConcept;
  portfolio: PortfolioConcept;
  map: CareerMap;
}

export function buildArtifacts(
  profile: CareerProfile,
  intelligence: CareerIntelligence,
): CareerArtifacts {
  const persona = detectPersona(profile);
  const proposed = intelligence.headline.proposed;

  return {
    persona,
    cv: buildCVDocument(profile, proposed),
    linkedin: buildLinkedInConcept(profile, proposed, persona),
    portfolio: buildPortfolioConcept(profile, persona),
    map: buildCareerMap(profile, proposed),
  };
}
