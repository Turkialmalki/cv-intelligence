import type { CSSProperties, ReactNode } from "react";

/**
 * A showroom card.
 *
 * Deliberately not the old `Tile`. That component had one surface — white,
 * hairline ring, small shadow — repeated twelve times, which is precisely
 * what made the page read as a dashboard: a page of identical white
 * rectangles is a template no matter how personal the words inside them are.
 *
 * The variants here exist to give the composition colour rhythm. On a deep
 * ground, a cream card, a saturated identity card, a photographic card and a
 * raised dark card sit next to each other as four different kinds of object.
 * That contrast is the whole mechanism the reference gets its richness from,
 * and it costs nothing but paint.
 *
 * Radius varies by size rather than being uniform — large cards carry 26px,
 * small ones 20px — because identical corners on every tile is the other
 * tell of a generated grid.
 *
 * The entrance is a CSS animation rather than a JavaScript one, and that is a
 * correctness decision rather than a performance one. A JS-driven `opacity: 0`
 * start leaves a card invisible if anything interrupts the animation —
 * a hydration mismatch elsewhere on the page did exactly that during
 * development and blanked half the grid. A keyframe with `animation-fill-mode:
 * both` cannot get stuck: it is owned by the compositor, it always reaches its
 * final frame, and `prefers-reduced-motion` collapses it to the final state
 * immediately.
 */

export type SurfaceVariant =
  /** Warm off-white. The reading surfaces. */
  | "paper"
  /** Tinted light card — the reference's lavender tile. */
  | "tint"
  /** Saturated identity gradient. One or two per page, never more. */
  | "identity"
  /** Raised dark card on the dark ground. */
  | "raised"
  /** Near-black, for the closing card and the offer. */
  | "deep"
  /** No paint at all — the child supplies its own edge-to-edge surface. */
  | "bare";

const VARIANTS: Record<SurfaceVariant, string> = {
  paper: "text-[color:var(--sr-ink)]",
  tint: "text-[color:var(--sr-ink)]",
  identity: "text-white",
  raised: "text-white",
  deep: "text-white",
  bare: "",
};

function backgroundFor(variant: SurfaceVariant): CSSProperties {
  switch (variant) {
    case "paper":
      return { backgroundColor: "var(--sr-paper)" };
    case "tint":
      return { backgroundColor: "var(--sr-tint)" };
    case "identity":
      return {
        backgroundImage:
          "linear-gradient(145deg, var(--sr-primary), var(--sr-secondary) 72%)",
      };
    case "raised":
      return {
        backgroundColor: "var(--sr-ground-raised)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.07)",
      };
    case "deep":
      return {
        backgroundColor: "#07080f",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)",
      };
    case "bare":
      return {};
  }
}

export function Surface({
  children,
  variant = "paper",
  className = "",
  radius = "lg",
  interactive = false,
  onClick,
  label,
  style,
  delay = 0,
  id,
}: {
  children: ReactNode;
  variant?: SurfaceVariant;
  /** Grid placement, e.g. "lg:col-span-5 lg:row-span-2". */
  className?: string;
  radius?: "sm" | "lg";
  interactive?: boolean;
  onClick?: () => void;
  /** Accessible name when the whole card is the control. */
  label?: string;
  style?: CSSProperties;
  delay?: number;
  id?: string;
}) {
  const shell = `group relative isolate overflow-hidden ${
    radius === "lg" ? "rounded-[26px]" : "rounded-[20px]"
  } ${
    interactive
      ? "cursor-pointer transition-transform duration-300 ease-out hover:-translate-y-1"
      : ""
  } ${VARIANTS[variant]} ${className}`;

  const content = onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="relative block h-full w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--sr-ground)]"
    >
      {children}
    </button>
  ) : (
    <div className="relative h-full">{children}</div>
  );

  return (
    <div
      id={id}
      /*
       * The stagger runs once on mount, in reading order — not on scroll.
       *
       * Revealing each card as it enters the viewport meant everything below
       * the fold sat blank until scrolled to, and on a page whose entire job
       * is to show three artifacts at once, arriving at an empty rectangle is
       * the failure the grid was built to prevent.
       */
      className={`sr-card ${shell}`}
      style={{
        ...backgroundFor(variant),
        animationDelay: `${delay}s`,
        ...style,
      }}
    >
      {content}
    </div>
  );
}

/**
 * The small uppercase label most cards open with.
 *
 * `tone` follows the surface rather than the palette, because the same label
 * has to survive on cream, on a violet gradient and on near-black.
 */
export function Eyebrow({
  children,
  tone = "dark",
  className = "",
}: {
  children: ReactNode;
  tone?: "dark" | "light" | "accent";
  className?: string;
}) {
  const colour =
    tone === "light"
      ? "text-white/55"
      : tone === "accent"
        ? "text-[color:var(--sr-accent)]"
        : "text-[color:var(--sr-ink)]/45";

  return (
    <p
      className={`text-[10px] font-bold uppercase tracking-[0.18em] rtl:tracking-normal ${colour} ${className}`}
    >
      {children}
    </p>
  );
}
