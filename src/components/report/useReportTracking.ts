"use client";

import { useCallback, useEffect, useRef } from "react";

import type { ReportEventType } from "@/lib/crm/events";

/**
 * Report engagement tracking.
 *
 * Scope is deliberately small. It answers three questions the business needs
 * — has this person read their report, did they get as far as pricing, did
 * they start a checkout — and nothing else. No third-party script, no
 * fingerprinting, no page-level identifiers beyond the report token the
 * candidate already has.
 *
 * The session id is a random value in sessionStorage. It distinguishes one
 * reading session from another and is discarded when the tab closes.
 */

const SESSION_KEY = "cv-intelligence.session";
const seenKey = (token: string) => `cv-intelligence.seen.${token}`;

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
    // Private browsing can refuse storage. Tracking degrades; the report does
    // not, which is the correct order of priorities.
    return "no-session";
  }
}

export interface ReportTracker {
  track: (type: ReportEventType, metadata?: Record<string, string>) => void;
}

export function useReportTracking(token: string): ReportTracker {
  const sessionRef = useRef<string>("no-session");
  const sentRef = useRef(new Set<string>());

  const track = useCallback(
    (type: ReportEventType, metadata?: Record<string, string>) => {
      // Section events fire from an observer that can re-trigger on resize;
      // de-duplicating here keeps one reading session to one row per section.
      const dedupeKey = `${type}:${metadata?.section ?? metadata?.packageId ?? ""}`;
      if (sentRef.current.has(dedupeKey)) return;
      sentRef.current.add(dedupeKey);

      const body = JSON.stringify({
        type,
        sessionId: sessionRef.current,
        ...(metadata ? { metadata } : {}),
      });

      try {
        void fetch(`/api/report/${token}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => {
          // Tracking is best-effort by design.
        });
      } catch {
        // Ignore.
      }
    },
    [token],
  );

  useEffect(() => {
    sessionRef.current = readSessionId();

    // A return visit is a materially stronger buying signal than a first
    // read, so the two are recorded as different events rather than counted
    // together.
    let returning = false;
    try {
      returning = window.localStorage.getItem(seenKey(token)) !== null;
      window.localStorage.setItem(seenKey(token), String(Date.now()));
    } catch {
      // Treated as a first visit.
    }

    track(returning ? "report_return_visit" : "report_opened");
  }, [token, track]);

  return { track };
}

/**
 * Fires `section_viewed` the first time a section is genuinely on screen.
 *
 * `threshold: 0.35` rather than 0 so scrolling past a section at speed does
 * not count as reading it.
 */
export function useSectionView(
  tracker: ReportTracker,
  section: string,
  extra?: ReportEventType,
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
            tracker.track("section_viewed", { section });
            if (extra) tracker.track(extra);
            observer.disconnect();
          }
        },
        { threshold: 0.35 },
      );

      observer.observe(node);
    },
    [tracker, section, extra],
  );
}
