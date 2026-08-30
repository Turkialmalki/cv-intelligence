"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useLocale } from "@/lib/i18n/context";

/**
 * The opening analysis sequence.
 *
 * The analysis is already complete before this component mounts — the report
 * is server-rendered from the database. This animates the *presentation* of
 * work that has genuinely been done, and it is deliberately short: a fake
 * thirty-second loader would be a dark pattern, and a candidate who has
 * already been told their report is ready does not want to wait for it.
 *
 * It plays once per browser session and is skippable at any point. Readers
 * who prefer reduced motion never see it at all.
 *
 * Running exactly once per mount is load-bearing, not a nicety. This effect
 * writes the "already played" flag itself, so any second invocation would
 * read the flag it just wrote and take the early-exit path — leaving the
 * overlay on screen with its timers already cleaned up. React's StrictMode
 * double-invoke and `useReducedMotion` resolving from `null` to a boolean
 * both cause exactly that, so the run is guarded by a ref rather than by
 * the storage flag, and the motion preference is waited for before starting.
 *
 * FAIL OPEN. This overlay is opaque and covers the entire viewport, so every
 * way it can fail has to end with it gone rather than with it stuck. It is an
 * enhancement on top of a report that is already fully rendered underneath;
 * it is never a gate in front of one. Four independent escapes guarantee
 * that, and none of them depends on the stage timers finishing:
 *
 *   1. A wall-clock deadline. `setTimeout` is throttled in background tabs
 *      and suspended outright by mobile Safari, so returning to a tab that
 *      was backgrounded mid-sequence checks elapsed *time* rather than
 *      trusting a timer that may never fire.
 *   2. A visibility listener that applies (1) the moment the tab is shown.
 *   3. A hard watchdog well past the sequence length.
 *   4. Escape, and the always-present skip button.
 *
 * `onDone` is also called defensively: if a parent's handler throws, the
 * overlay still comes down, because a broken score animation is a far smaller
 * problem than an unreadable report.
 */

const STAGE_MS = 210;
const TAIL_MS = 480;
/**
 * How long the overlay may remain on screen under any circumstances.
 *
 * Generous next to the ~1.5s the sequence actually takes, and still short
 * enough that a reader who hit a pathological case is not left staring at a
 * white screen.
 */
const HARD_LIMIT_MS = 6000;
/**
 * How long to wait for `useReducedMotion` to report. If the media query never
 * resolves we skip the animation entirely rather than risk playing it for
 * someone who asked not to see it.
 */
const MOTION_RESOLVE_GRACE_MS = 400;

const playedKey = (token: string) => `cv-intelligence.sequence.${token}`;

export function AnalysisSequence({
  token,
  onDone,
}: {
  token: string;
  onDone: () => void;
}) {
  const { t } = useLocale();
  const reduceMotion = useReducedMotion();
  const stages = t.narrative.scanStages;

  const [visible, setVisible] = useState(false);
  const [stage, setStage] = useState(0);
  const startedRef = useRef(false);
  const finishedRef = useRef(false);
  /** Wall-clock time by which the overlay must be gone. */
  const deadlineRef = useRef<number>(0);

  // Idempotent, and safe to call from a timer, an event listener or a click.
  // A throwing `onDone` must not be able to leave the overlay up.
  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setVisible(false);
    try {
      onDone();
    } catch {
      // The report is already rendered underneath; nothing to recover.
    }
  }, [onDone]);

  // Escape always dismisses, and so does coming back to a tab that was
  // backgrounded past the deadline — mobile Safari suspends timers outright,
  // so elapsed time is the only trustworthy signal there.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        deadlineRef.current > 0 &&
        Date.now() >= deadlineRef.current
      ) {
        finish();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [finish]);

  // If the motion preference never resolves, fail open: no animation, report
  // visible. Waiting forever on a media query would strand the reader.
  useEffect(() => {
    if (reduceMotion !== null) return;
    const timer = setTimeout(() => {
      if (startedRef.current) return;
      startedRef.current = true;
      finish();
    }, MOTION_RESOLVE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [reduceMotion, finish]);

  useEffect(() => {
    // `useReducedMotion` reports null until it has read the media query.
    // Starting before then would play the animation for someone who asked
    // not to see it.
    if (reduceMotion === null) return;
    if (startedRef.current) return;
    startedRef.current = true;

    let alreadyPlayed = false;
    try {
      alreadyPlayed = window.sessionStorage.getItem(playedKey(token)) !== null;
    } catch {
      // Private browsing can refuse storage; treat it as a first visit.
    }

    if (alreadyPlayed || reduceMotion) {
      finish();
      return;
    }

    try {
      window.sessionStorage.setItem(playedKey(token), "1");
    } catch {
      // At worst the sequence plays again on a later visit.
    }

    setVisible(true);

    const runMs = stages.length * STAGE_MS + TAIL_MS;
    deadlineRef.current = Date.now() + runMs;

    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let i = 1; i <= stages.length; i += 1) {
      timers.push(setTimeout(() => setStage(i), i * STAGE_MS));
    }
    timers.push(setTimeout(finish, runMs));
    // The watchdog. Independent of the sequence above, so a throttled or
    // mis-scheduled stage timer cannot keep the overlay on screen.
    timers.push(setTimeout(finish, HARD_LIMIT_MS));

    return () => timers.forEach(clearTimeout);
  }, [token, reduceMotion, stages.length, finish]);

  const progress = stages.length > 0 ? stage / stages.length : 1;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="sequence"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-white"
          role="status"
          aria-live="polite"
          aria-label={stages[Math.min(stage, stages.length - 1)]}
        >
          <div className="w-full max-w-md px-6">
            <ul className="space-y-2">
              {stages.map((label, index) => {
                const done = index < stage;
                const active = index === stage;
                return (
                  <li key={label} className="flex items-center gap-3">
                    <span
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-all duration-300 ${
                        done
                          ? "border-signal-positive bg-signal-positive text-white"
                          : active
                            ? "border-ink-400 text-transparent"
                            : "border-ink-200 text-transparent"
                      }`}
                    >
                      <Check
                        className={`h-3 w-3 transition-transform duration-300 ${
                          done ? "scale-100" : "scale-0"
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                    <span
                      className={`text-[14px] transition-colors duration-300 ${
                        done
                          ? "text-ink-900"
                          : active
                            ? "text-ink-700"
                            : "text-ink-300"
                      }`}
                    >
                      {label}
                    </span>
                  </li>
                );
              })}
            </ul>

            {/* A real measure of how far through the list we are, not a
                decorative bar detached from the steps above it. */}
            <div
              className="mt-7 h-0.5 w-full overflow-hidden rounded-full bg-ink-100"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-ink-900 transition-[width] duration-300 ease-out"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>

            <button
              type="button"
              onClick={finish}
              className="mt-5 text-[13px] font-medium text-ink-400 underline-offset-4 hover:text-ink-700 hover:underline"
            >
              {t.narrative.scanSkip}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
