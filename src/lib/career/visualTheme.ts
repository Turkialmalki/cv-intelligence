import type { Persona } from "./artifacts/persona";
import { normalizeForMatch } from "../analysis/text";

/**
 * The art direction for one person's showroom.
 *
 * The commercial problem this solves: a page that looks the same for a
 * telecom engineer and for an HR manager announces that it was generated, and
 * the entire persuasive claim of the showroom is that it was made for them.
 * A single brand palette applied uniformly reads as a template no matter how
 * good the words are.
 *
 * So the page is painted from here. The persona chooses a family — the ground
 * colour, the accent ramp, the kind of abstract graphic the identity cards
 * carry — and a hash of the person's own name rotates the accent a few
 * degrees inside that family, so two technologists are recognisably the same
 * product without being the same picture.
 *
 * Nothing here changes a single fact. It selects colours and a graphic
 * primitive; the same CVDocument renders under every theme.
 */

export const GRAPHIC_STYLES = [
  /** Nodes joined by links. Telecom, networks, IT, infrastructure. */
  "network",
  /** Ruled data field. Finance, analytics, accounting. */
  "grid",
  /** Load-bearing geometry. Engineering, construction, operations. */
  "structure",
  /** Orbiting people-points. HR, service, sales, education. */
  "constellation",
  /** Layered contours. Creative, marketing, design. */
  "waves",
] as const;

export type GraphicStyle = (typeof GRAPHIC_STYLES)[number];

export interface CareerPalette {
  /** The page ground. Deep, and the reason the cards read as objects. */
  ground: string;
  /** A lighter ground, for elevated dark cards sitting on the ground. */
  groundRaised: string;
  /** The saturated identity colour. Big surfaces, gradients, CTAs. */
  primary: string;
  /** A second stop, so gradients have somewhere to travel. */
  secondary: string;
  /** High-energy highlight. Used sparingly — one word, one rule, one dot. */
  accent: string;
  /** The warm light card colour. Never pure white; that reads as a form. */
  paper: string;
  /** Tinted light card, the reference's lavender tile. */
  tint: string;
  /** Text on `paper`/`tint`. */
  ink: string;
}

export interface CareerVisualTheme {
  persona: Persona;
  palette: CareerPalette;
  graphicStyle: GraphicStyle;
  /** Treatment for the portfolio artifact card. */
  portfolioStyle: "dark-tech" | "editorial" | "gallery" | "civic";
  /** Treatment for the CV letterhead. */
  cvStyle: "minimal-editorial" | "structured" | "classic";
  /** 0–359. The per-person rotation already folded into the palette. */
  hue: number;
}

/* -------------------------------------------------------------------------- */
/* Families                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One family per persona.
 *
 * Chosen so that adjacent careers do not collide: an operations lead and a
 * software engineer sit in genuinely different rooms, and neither of them is
 * the default violet. The grounds are all dark because the reference's whole
 * effect comes from light and photographic cards floating on a deep field —
 * white-on-white was exactly what made the previous version read as a report.
 */
const FAMILIES: Record<
  Persona,
  {
    palette: CareerPalette;
    graphicStyle: GraphicStyle;
    portfolioStyle: CareerVisualTheme["portfolioStyle"];
    cvStyle: CareerVisualTheme["cvStyle"];
  }
> = {
  technology: {
    palette: {
      ground: "#0a0d24",
      groundRaised: "#131736",
      primary: "#5b3fdb",
      secondary: "#3d7bf7",
      accent: "#57d2ff",
      paper: "#f7f6fb",
      tint: "#ded9fb",
      ink: "#12132a",
    },
    graphicStyle: "network",
    portfolioStyle: "dark-tech",
    cvStyle: "minimal-editorial",
  },

  executive: {
    palette: {
      ground: "#0b1020",
      groundRaised: "#151b2f",
      primary: "#1e3a6e",
      secondary: "#2f5c9e",
      accent: "#d9b26a",
      paper: "#f8f6f1",
      tint: "#dfe6f2",
      ink: "#101526",
    },
    graphicStyle: "structure",
    portfolioStyle: "editorial",
    cvStyle: "classic",
  },

  business: {
    palette: {
      ground: "#07131c",
      groundRaised: "#0f2130",
      primary: "#0d5c53",
      secondary: "#12a672",
      accent: "#7fe3b0",
      paper: "#f7f7f2",
      tint: "#cfeade",
      ink: "#0a1a18",
    },
    graphicStyle: "grid",
    portfolioStyle: "editorial",
    cvStyle: "structured",
  },

  operations: {
    palette: {
      ground: "#12141a",
      groundRaised: "#1c1f28",
      primary: "#2b4a7d",
      secondary: "#4d7bb5",
      accent: "#f0a640",
      paper: "#f7f5f2",
      tint: "#dfe3ea",
      ink: "#14171d",
    },
    graphicStyle: "structure",
    portfolioStyle: "civic",
    cvStyle: "structured",
  },

  creative: {
    palette: {
      ground: "#150a22",
      groundRaised: "#221136",
      primary: "#6d2fb0",
      secondary: "#c2417f",
      accent: "#ffb347",
      paper: "#faf6f4",
      tint: "#efd9ea",
      ink: "#1d1024",
    },
    graphicStyle: "waves",
    portfolioStyle: "gallery",
    cvStyle: "minimal-editorial",
  },

  graduate: {
    palette: {
      ground: "#0a1526",
      groundRaised: "#132139",
      primary: "#2563c9",
      secondary: "#4f9dea",
      accent: "#ffc94d",
      paper: "#f8f8f5",
      tint: "#d6e6f8",
      ink: "#0f1a2b",
    },
    graphicStyle: "constellation",
    portfolioStyle: "civic",
    cvStyle: "minimal-editorial",
  },
};

/**
 * Career themes that override the persona's graphic.
 *
 * A telecom technician and a data analyst both classify as `technology`, but
 * a signal-and-node field means something to the first and nothing to the
 * second. The graphic is the one part of the theme a reader could plausibly
 * connect to their own work, so it follows the evidence rather than the
 * bucket.
 */
const THEME_GRAPHIC: ReadonlyArray<{ match: string; style: GraphicStyle }> = [
  { match: "telecom", style: "network" },
  { match: "network", style: "network" },
  { match: "software engineering", style: "network" },
  { match: "cybersecurity", style: "network" },
  { match: "it support", style: "network" },
  { match: "data & analytics", style: "grid" },
  { match: "finance & accounting", style: "grid" },
  { match: "construction", style: "structure" },
  { match: "engineering", style: "structure" },
  { match: "logistics & supply chain", style: "structure" },
  { match: "real estate", style: "structure" },
  { match: "operations & service delivery", style: "structure" },
  { match: "hr & talent", style: "constellation" },
  { match: "sales & business development", style: "constellation" },
  { match: "education", style: "constellation" },
  { match: "healthcare", style: "constellation" },
  { match: "design & user experience", style: "waves" },
  { match: "marketing & growth", style: "waves" },
];

/* -------------------------------------------------------------------------- */

/**
 * A stable small integer from a string.
 *
 * Deterministic on purpose: the same person must get the same showroom every
 * time they open their link, including after a regeneration. A random seed
 * would repaint their page between two visits, which reads as instability in
 * the one product whose whole argument is care.
 */
function hashOf(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

/**
 * Rotates a hex colour a few degrees around the wheel.
 *
 * ±14° at most. Enough that two people in the same family have visibly
 * different accents; small enough that neither of them leaves the family — an
 * unconstrained rotation is how you end up with a mustard page next to
 * somebody's real name.
 */
function rotate(hex: string, degrees: number): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  const nextHue = (h + degrees + 360) % 360;

  // HSL back to RGB.
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((nextHue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    nextHue < 60
      ? [c, x, 0]
      : nextHue < 120
        ? [x, c, 0]
        : nextHue < 180
          ? [0, c, x]
          : nextHue < 240
            ? [0, x, c]
            : nextHue < 300
              ? [x, 0, c]
              : [c, 0, x];

  const channel = (n: number) =>
    Math.round(Math.min(255, Math.max(0, (n + m) * 255)))
      .toString(16)
      .padStart(2, "0");

  return `#${channel(r1)}${channel(g1)}${channel(b1)}`;
}

export interface VisualThemeInput {
  persona: Persona;
  /** The person's evidenced career themes, strongest first. */
  careerThemes: readonly string[];
  /** Their name, or any stable per-person string. Drives the rotation. */
  seed: string | null;
}

export function buildVisualTheme({
  persona,
  careerThemes,
  seed,
}: VisualThemeInput): CareerVisualTheme {
  const family = FAMILIES[persona] ?? FAMILIES.business;
  const hash = hashOf(seed ?? persona);

  // −14°…+14°, in 4° steps, so the variants are distinguishable rather than
  // a continuum of near-identical purples.
  const drift = ((hash % 8) - 4) * 4;

  const graphicStyle = graphicFor(careerThemes) ?? family.graphicStyle;

  return {
    persona,
    graphicStyle,
    portfolioStyle: family.portfolioStyle,
    cvStyle: family.cvStyle,
    hue: hash % 360,
    palette: {
      ...family.palette,
      primary: rotate(family.palette.primary, drift),
      secondary: rotate(family.palette.secondary, drift),
      accent: rotate(family.palette.accent, drift / 2),
      tint: rotate(family.palette.tint, drift),
    },
  };
}

function graphicFor(careerThemes: readonly string[]): GraphicStyle | null {
  for (const theme of careerThemes) {
    const folded = normalizeForMatch(theme);
    const hit = THEME_GRAPHIC.find((entry) =>
      folded.includes(normalizeForMatch(entry.match)),
    );
    if (hit) return hit.style;
  }
  return null;
}

/**
 * The theme as CSS custom properties.
 *
 * Handed to the showroom root so every tile can paint from `var(--sr-…)`
 * rather than receiving a palette prop through six levels of component. It
 * also means the theme survives into the CV and portfolio artifacts, which
 * are rendered by components shared with the lightbox.
 */
export function themeVars(theme: CareerVisualTheme): Record<string, string> {
  const { palette } = theme;
  return {
    "--sr-ground": palette.ground,
    "--sr-ground-raised": palette.groundRaised,
    "--sr-primary": palette.primary,
    "--sr-secondary": palette.secondary,
    "--sr-accent": palette.accent,
    "--sr-paper": palette.paper,
    "--sr-tint": palette.tint,
    "--sr-ink": palette.ink,
  };
}
