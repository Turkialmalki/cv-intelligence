"use client";

import { useCallback, useEffect, useRef } from "react";

import type { CareerEventType } from "@/lib/career/events";

/**
 * Career preview engagement tracking.
 *
 * Modelled on the report tracker, and deliberately just as narrow. It answers
 * whether the preview was opened, whether they came back, which of the three
 * persuasive sections they actually read, and whether they reached the offer.
 * Nothing else. No third-party script, no fingerprint, no dwell timers.
 *
 * The session id lives in sessionStorage and dies with the tab; the "seen"
 * marker lives in localStorage so a return visit on a later day — the
 * strongest pre-purchase signal there is — can be told apart from a scroll.
 */

const SESSION_KEY = "cv-intelligence.career.session";
const seenKey = (token: string) => `cv-intelligence.career.seen.${token}`;

function readSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created =
      typeof crypto?.randomUUID === "function"
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2).padEnd(12, "0");
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    // Private browsing refuses storage. Tracking degrades; the page does not.
    return "no-session-000";
  }
}

export interface CareerTracker {
  track: (type: CareerEventType, metadata?: Record<string, string>) => void;
}

export function useCareerTracking(token: string): CareerTracker {
  const sessionRef = useRef<string>("no-session-000");
  const sentRef = useRef(new Set<string>());

  const track = useCallback(
    (type: CareerEventType, metadata?: Record<string, string>) => {
      const dedupeKey = `${type}:${metadata?.section ?? metadata?.packageId ?? ""}`;
      if (sentRef.current.has(dedupeKey)) return;
      sentRef.current.add(dedupeKey);

      try {
        void fetch(`/api/career/${token}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type,
            sessionId: sessionRef.current,
            ...(metadata ? { metadata } : {}),
          }),
          keepalive: true,
        }).catch(() => {
          // Best-effort by design.
        });
      } catch {
        // Ignore.
      }
    },
    [token],
  );

  useEffect(() => {
    sessionRef.current = readSessionId();

    let returning = false;
    try {
      returning = window.localStorage.getItem(seenKey(token)) !== null;
      window.localStorage.setItem(seenKey(token), String(Date.now()));
    } catch {
      // Treated as a first visit.
    }

    track(returning ? "preview_returned" : "preview_opened");
  }, [token, track]);

  return { track };
}

/**
 * Fires an event the first time a section is genuinely on screen.
 *
 * `threshold: 0.4` rather than 0, so scrolling past at speed does not count
 * as having read it — the whole value of these events is that they mean
 * something.
 */
export function useSectionView(
  tracker: CareerTracker,
  event: CareerEventType,
): (node: HTMLElement | null) => void {
  const observed = useRef<HTMLElement | null>(null);

  return useCallback(
    (node: HTMLElement | null) => {
      if (!node || observed.current === node) return;
      observed.current = node;

      if (typeof IntersectionObserver === "undefined") return;

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            tracker.track(event);
            observer.disconnect();
          }
        },
        { threshold: 0.4 },
      );

      observer.observe(node);
    },
    [tracker, event],
  );
}
