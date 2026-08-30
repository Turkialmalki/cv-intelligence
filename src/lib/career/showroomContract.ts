import type { CareerPresenceAnalysis } from "./analysis";
import type { FullCVDocument } from "./artifacts/fullCv";
import type { CareerIntelligence } from "./intelligence";
import type { OfferRecommendation } from "./offer";

/**
 * Exactly what the browser is allowed to receive.
 *
 * The showroom used to be handed the whole `CareerIntelligence`, the whole
 * `CareerPresenceAnalysis` and the whole offer, and rendered perhaps a fifth
 * of it. The rest still crossed the wire — and the parts it did not render
 * included every `evidence` field, which is *verbatim text lifted from the
 * person's own profile*, kept so the quality gate can trace a claim back to
 * its source.
 *
 * Nothing displayed it, so nothing looked wrong. It was in the HTML, in the
 * RSC flight payload and in the network tab all the same, which a leak check
 * against the built application found and no amount of reading the JSX would
 * have. That is the argument for a contract rather than a convention: the
 * only reliable way to not send something is to have no code path that can.
 *
 * The rule these types encode: derived statements the page shows, and nothing
 * else. No evidence quotes, no scoring rationale, no per-dimension breakdown,
 * no locked recommendation bodies, no paid rewriting.
 *
 * Adding a field here is a deliberate act. Widening one of these back to its
 * full domain type is how the leak comes back.
 */

/** The single gap statement, the transformation, and counts of what is held. */
export interface ShowroomIntelligence {
  biggestProblem: { en: string; ar: string };
  /**
   * The person's own current wording and the rewrite of it.
   *
   * `current` is verbatim from their profile and is theirs already; `proposed`
   * is one rewritten line, published on purpose as proof the service is real.
   * Every *other* rewritten line is absent — not hidden, absent.
   */
  transformation: { current: string; proposed: string } | null;
  /** How many further improvements exist. A number, never their contents. */
  additionalCount: number;
  /** Titles only. The recommendations themselves are the work being sold. */
  lockedOpportunities: Array<{ id: string; label: string; labelAr: string }>;
}

export interface ShowroomPresence {
  score: number;
  gap: number;
}

export interface ShowroomOffer {
  reason: string;
  reasonAr: string;
}

export function toShowroomIntelligence(
  intelligence: CareerIntelligence,
): ShowroomIntelligence {
  return {
    biggestProblem: {
      en: intelligence.biggestProblem.en,
      ar: intelligence.biggestProblem.ar,
    },
    transformation: intelligence.transformation
      ? {
          current: intelligence.transformation.current,
          proposed: intelligence.transformation.proposed,
        }
      : null,
    additionalCount: intelligence.additionalCount,
    lockedOpportunities: intelligence.lockedOpportunities.map((entry) => ({
      id: entry.id,
      label: entry.label,
      labelAr: entry.labelAr,
    })),
  };
}

/**
 * Two numbers.
 *
 * Not the dimension breakdown: each dimension carries the verbatim line that
 * drove its score, and the page shows a headline figure and a gap.
 */
export function toShowroomPresence(
  analysis: CareerPresenceAnalysis,
): ShowroomPresence {
  return { score: analysis.score, gap: analysis.gap };
}

export function toShowroomOffer(offer: OfferRecommendation): ShowroomOffer {
  return { reason: offer.reason, reasonAr: offer.reasonAr };
}

/* -------------------------------------------------------------------------- */
/* The rebuilt CV                                                             */
/* -------------------------------------------------------------------------- */

/**
 * The full rebuilt CV, as the browser receives it.
 *
 * This one deserves a note, because it looks like the contract being widened
 * to the exact thing it was written to prevent. It is not — the boundary moved
 * on purpose, and moving it is the product change.
 *
 * The old model withheld the *rewriting* of every role past the first: it was
 * the thing being sold, so it was never serialised. The new model renders the
 * whole document, because a person who watches their own CV become better has
 * a reason to buy that a locked box never gave them, and sells the ability to
 * **take it away** — copy, download, print, export.
 *
 * That is a deliberate, reviewed trade, not a leak. What makes it safe is that
 * the paid artefact moved rather than disappeared: the clean, paste-ready
 * serialisation lives in `renderExportText`, which has no code path from a
 * free request, and the entitlement check sits at the export route.
 *
 * ## What still does not cross the wire
 *
 * Three fields, each removed on purpose:
 *
 *   - `needsConfirmation` — operator workflow. It lists what a real CV needs
 *     that the source never supplied ("Email address", "Employment dates"),
 *     and it is a note to us about this person's record, not a thing to show
 *     the person.
 *   - `grounded` — an internal verdict about whether the rewrite passed the
 *     quality gate. A document that failed is not published at all, so the
 *     browser never needs the flag, and shipping it would invite a UI that
 *     renders an ungrounded CV with a warning instead of withholding it.
 *   - each bullet's `origin` — whether a model or the deterministic rewriter
 *     produced that line. Useful in an audit, nobody's business in a browser.
 *
 * Adding a fourth field here is the same deliberate act it has always been.
 */
export interface ShowroomFullCVBullet {
  text: string;
  /** Whether this line differs from the person's own wording. */
  rewritten: boolean;
}

export interface ShowroomFullCVRole {
  title: string | null;
  organization: string | null;
  location: string | null;
  dateText: string | null;
  isCurrent: boolean;
  bullets: ShowroomFullCVBullet[];
}

export interface ShowroomFullCV {
  language: "en" | "ar";
  dir: "ltr" | "rtl";
  name: string | null;
  headline: string | null;
  contact: string[];
  summary: string | null;
  experience: ShowroomFullCVRole[];
  skills: string[];
  education: FullCVDocument["education"];
  certifications: FullCVDocument["certifications"];
  achievements: string[];
}

export function toShowroomFullCV(document: FullCVDocument): ShowroomFullCV {
  return {
    language: document.language,
    dir: document.dir,
    name: document.name,
    headline: document.headline,
    contact: document.contact,
    summary: document.summary,
    experience: document.experience.map((role) => ({
      title: role.title,
      organization: role.organization,
      location: role.location,
      dateText: role.dateText,
      isCurrent: role.isCurrent,
      // Mapped field by field rather than spread: a spread would carry
      // `origin` across the moment somebody adds a field to the source type.
      bullets: role.bullets.map((bullet) => ({
        text: bullet.text,
        rewritten: bullet.rewritten,
      })),
    })),
    skills: document.skills,
    education: document.education,
    certifications: document.certifications,
    achievements: document.achievements,
  };
}
