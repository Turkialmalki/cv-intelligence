"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The phone shape of the showroom.
 *
 * A Bento is a desktop composition. Shrinking it to one column produces a
 * twelve-screen scroll in which the three artifacts — the entire argument —
 * are seen one at a time, several screens apart, which is exactly the failure
 * the grid was built to fix. So on a phone the artifacts become a swipe
 * gallery and the purchase follows the reader down the page.
 */

/* -------------------------------------------------------------------------- */
/* Swipe gallery                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Horizontal, snapping, app-like on a phone; dissolved entirely on desktop.
 *
 * `lg:contents` removes this wrapper from the layout above the breakpoint, so
 * its children become direct grid items of the showroom and take their own
 * column spans. One set of cards, two genuinely different layouts, no
 * duplicated markup.
 */
export function SwipeRow({
  children,
  className = "",
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <div
      /*
        `min-w-0` is load-bearing.

        A grid item defaults to `min-width: auto`, which means its intrinsic
        content width becomes a floor. Three cards at 85vw each therefore
        widened the whole grid column past the viewport and pushed every other
        card on the page off the right edge — the row scrolled, but so did the
        document. Nothing about the visual design suggests this; it is the
        single line that makes the phone layout work.
      */
      className={`-mx-4 flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-7 sm:px-7 lg:mx-0 lg:contents lg:overflow-visible lg:px-0 ${className}`}
      style={{ scrollbarWidth: "none" }}
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}

/** Sizing for a single card inside {@link SwipeRow}. Neutral on desktop. */
export const SWIPE_ITEM = "w-[85vw] shrink-0 snap-center sm:w-[62vw] lg:w-auto lg:shrink";

/* -------------------------------------------------------------------------- */
/* Sticky purchase bar                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The entry purchase, following the reader on a phone.
 *
 * It appears only once they have actually reached the CV — offering to sell
 * something before showing it is what makes a page feel like an ad — and it
 * gets out of the way when the real offer card is on screen, so the reader is
 * never looking at two competing buttons for the same thing.
 */
export function StickyUnlockBar({
  visible,
  title,
  price,
  ctaLabel,
  onCta,
  pending,
}: {
  visible: boolean;
  title: string;
  price: ReactNode;
  ctaLabel: string;
  onCta: () => void;
  pending: boolean;
}) {
  const reduce = useReducedMotion();

  return (
    <AnimatePresence>
      {visible && (
        /*
         * On desktop too, since the full CV became the page.
         *
         * The bar used to be `lg:hidden` because on a wide screen the offer
         * card was never far from the reader. That stopped being true when the
         * whole rebuilt CV started rendering inline: somebody can now spend a
         * long scroll inside their own document with no purchase affordance
         * anywhere on screen, which is exactly where the intent to buy peaks.
         * It is constrained and centred rather than full-bleed, so it reads as
         * a bar rather than a takeover, and it still disarms whenever the real
         * unlock panel is visible — the reader never faces two competing
         * buttons for the same thing.
         */
        <motion.div
          className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3 lg:mx-auto lg:max-w-2xl lg:px-0"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          initial={reduce ? false : { y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduce ? undefined : { y: 80, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="flex items-center gap-3 rounded-[18px] bg-[#07080f]/95 p-2.5 ps-4 shadow-[0_8px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/10 backdrop-blur">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-white/60">
                {title}
              </p>
              <p className="num text-[17px] font-black leading-tight text-white">
                {price}
              </p>
            </div>
            <button
              type="button"
              onClick={onCta}
              disabled={pending}
              className="shrink-0 rounded-[13px] px-5 py-3 text-[13.5px] font-bold text-white disabled:opacity-50"
              style={{
                backgroundImage:
                  "linear-gradient(135deg, var(--sr-primary), var(--sr-secondary))",
              }}
            >
              {pending ? "…" : ctaLabel}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/* Visibility                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Whether an element is currently on screen, and whether it ever has been.
 *
 * The sticky bar needs both: `seen` arms it once the CV has been reached,
 * `visible` on the offer card disarms it while the real purchase panel is in
 * front of the reader.
 */
export function useVisibility(): {
  ref: (node: HTMLElement | null) => void;
  visible: boolean;
  seen: boolean;
} {
  const [visible, setVisible] = useState(false);
  const [seen, setSeen] = useState(false);
  const observed = useRef<HTMLElement | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);

  useEffect(() => () => observer.current?.disconnect(), []);

  const ref = useCallback((node: HTMLElement | null) => {
    if (node === observed.current) return;
    observer.current?.disconnect();
    observed.current = node;
    if (!node || typeof IntersectionObserver === "undefined") return;

    observer.current = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setVisible(entry.isIntersecting);
        if (entry.isIntersecting) setSeen(true);
      },
      { threshold: 0.25 },
    );
    observer.current.observe(node);
  }, []);

  return { ref, visible, seen };
}
