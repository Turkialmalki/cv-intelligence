import type { ReportEventType } from "./events";

/**
 * Lead temperature.
 *
 * A small, explainable additive model — deliberately not machine learning.
 * The admin has to be able to look at a HOT badge and know exactly why it is
 * hot, otherwise it is noise. Every contributing signal is returned alongside
 * the score so the UI can show its own reasoning.
 */

export type Temperature = "cold" | "warm" | "hot" | "converted";

export interface TemperatureSignalEvent {
  type: ReportEventType;
  createdAt: string;
}

export interface TemperatureReason {
  key: string;
  points: number;
  label: string;
}

export interface TemperatureResult {
  temperature: Temperature;
  score: number;
  reasons: TemperatureReason[];
  openCount: number;
}

/** Score at or above which a lead is worth contacting today. */
export const HOT_THRESHOLD = 6;
export const WARM_THRESHOLD = 3;

const RETURN_VISIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * @param events   Every engagement event for the lead's report, any order.
 * @param options  `hasPaidOrder` short-circuits to `converted`: once someone
 *                 has paid, how warm they were stops being interesting.
 */
export function computeTemperature(
  events: readonly TemperatureSignalEvent[],
  options: { hasPaidOrder?: boolean } = {},
): TemperatureResult {
  const opens = events.filter(
    (e) => e.type === "report_opened" || e.type === "report_return_visit",
  );
  const openCount = opens.length;

  if (options.hasPaidOrder) {
    return {
      temperature: "converted",
      score: 100,
      reasons: [{ key: "purchased", points: 0, label: "Purchased" }],
      openCount,
    };
  }

  const reasons: TemperatureReason[] = [];

  if (openCount >= 4) {
    reasons.push({
      key: "opens_many",
      points: 3,
      label: `Report opened ${openCount} times`,
    });
  } else if (openCount >= 2) {
    reasons.push({
      key: "opens_few",
      points: 2,
      label: `Report opened ${openCount} times`,
    });
  } else if (openCount === 1) {
    reasons.push({ key: "opens_one", points: 1, label: "Report opened" });
  }

  if (events.some((e) => e.type === "pricing_viewed")) {
    reasons.push({ key: "pricing", points: 2, label: "Viewed pricing" });
  }

  if (events.some((e) => e.type === "checkout_started")) {
    reasons.push({ key: "checkout", points: 4, label: "Started checkout" });
  }

  // A return the next day is a stronger buying signal than several opens in
  // one sitting, which is usually a single reading session.
  const timestamps = opens
    .map((e) => new Date(e.createdAt).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);

  const first = timestamps[0];
  const last = timestamps[timestamps.length - 1];
  if (
    first !== undefined &&
    last !== undefined &&
    last - first >= RETURN_VISIT_WINDOW_MS
  ) {
    reasons.push({
      key: "returned",
      points: 2,
      label: "Returned after 24 hours",
    });
  }

  const score = reasons.reduce((sum, r) => sum + r.points, 0);

  const temperature: Temperature =
    score >= HOT_THRESHOLD ? "hot" : score >= WARM_THRESHOLD ? "warm" : "cold";

  return { temperature, score, reasons, openCount };
}

export const TEMPERATURE_LABELS: Record<
  Temperature,
  { en: string; ar: string }
> = {
  cold: { en: "Cold", ar: "بارد" },
  warm: { en: "Warm", ar: "مهتم" },
  hot: { en: "Hot", ar: "ساخن" },
  converted: { en: "Converted", ar: "تحوّل لعميل" },
};
