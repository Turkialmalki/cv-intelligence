"use client";

import { ArrowRight } from "lucide-react";

import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import type { AnalysisResult } from "@/lib/analysis/schema";
import { useLocale } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import type { PotentialGain } from "@/lib/report/narrative";

import { scoreColor } from "./ScoreGauge";

interface ReportHeroProps {
  result: AnalysisResult;
  candidateName: string | null;
  targetRole: string | null;
  potentialRange: { low: number; high: number };
  gains: PotentialGain[];
  /**
   * True once the opening sequence has finished. It gates the counting
   * animation only — never whether the score is on the page.
   */
  reveal: boolean;
}

/**
 * The report's opening.
 *
 * Everything above the fold answers one question: how is this person's CV
 * doing, for the role they actually want. The current score and the estimated
 * potential sit side by side because the distance between them is the whole
 * argument of the page — and the potential is labelled as an estimate and
 * shown as a band, never as a promise.
 *
 * The entrance is a CSS animation rather than a JS one, and the score renders
 * as its real value before hydration. That matters more here than anywhere
 * else in the product: these links are opened from a LinkedIn message on a
 * phone, and a hero that starts at `opacity: 0` until JavaScript runs is a
 * blank page on a slow connection. The sequence overlay covers this content
 * while it plays, so nothing needs to be hidden underneath it.
 */
export function ReportHero({
  result,
  candidateName,
  targetRole,
  potentialRange,
  gains,
  reveal,
}: ReportHeroProps) {
  const { t, locale } = useLocale();
  const n = t.narrative;

  const firstName = candidateName?.trim().split(/\s+/)[0] ?? null;
  const title = firstName
    ? fill(n.heroTitle, { name: firstName })
    : n.heroTitleNoName;

  const headroom = result.potentialScore - result.overallScore;
  const support = headroom >= 8 ? n.heroSupport : n.heroSupportStrong;
  const color = scoreColor(result.overallScore);
  const hasRange = potentialRange.high > potentialRange.low;

  return (
    <header className="ambient-top relative overflow-hidden border-b border-ink-200/60">
      <div
        className="grid-faint pointer-events-none absolute inset-0"
        aria-hidden="true"
      />

      <div className="container-page relative py-12 sm:py-16">
        <div className="animate-fade-up">
          <p className="eyebrow">{n.heroEyebrow}</p>

          <h1 className="mt-3 max-w-2xl text-[1.9rem] font-bold leading-[1.15] text-ink-900 sm:text-[2.6rem]">
            {title}
          </h1>

          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-500 sm:text-base">
            {support}
          </p>

          <div className="mt-6 inline-flex flex-wrap items-center gap-2 rounded-xl border border-ink-200 bg-white/70 px-3.5 py-2 backdrop-blur">
            <span className="text-[12px] font-medium text-ink-400">
              {n.heroTargetLabel}
            </span>
            <span className="text-[14px] font-semibold text-ink-900">
              {targetRole?.trim() || n.heroTargetUnset}
            </span>
          </div>
        </div>

        {/* Score pair. Stacks on mobile, where most of these reports are read. */}
        <div
          className="animate-fade-up mt-9 grid gap-3 sm:mt-11 sm:grid-cols-[1fr_auto_1fr] sm:items-stretch sm:gap-4"
          style={{ animationDelay: "80ms" }}
        >
          <div className="card p-5 sm:p-6">
            <div className="eyebrow">{n.heroCurrentLabel}</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span
                className="num text-[3.25rem] font-bold leading-none sm:text-[4rem]"
                style={{ color }}
              >
                {reveal ? (
                  <AnimatedNumber value={result.overallScore} duration={1100} />
                ) : (
                  result.overallScore
                )}
              </span>
              <span className="num text-[15px] font-semibold text-ink-400">
                / 100
              </span>
            </div>
            <div className="mt-2.5 text-[13px] font-medium text-ink-500">
              {t.classifications[result.classification]}
            </div>
          </div>

          <div
            className="hidden place-items-center px-1 sm:grid"
            aria-hidden="true"
          >
            <ArrowRight className="h-5 w-5 text-ink-300 rtl:rotate-180" />
          </div>

          <div className="card border-signal-positive/30 bg-signal-positive/[0.04] p-5 sm:p-6">
            <div className="eyebrow text-signal-positive">
              {n.heroPotentialLabel}
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="num text-[3.25rem] font-bold leading-none text-signal-positive sm:text-[4rem]">
                {hasRange
                  ? `${potentialRange.low}–${potentialRange.high}`
                  : potentialRange.high}
              </span>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-ink-500">
              {n.estimatedNote}
            </p>
          </div>
        </div>

        {/* Where the headroom comes from, itemised. Without this the second
            number is just a claim. */}
        {gains.length > 0 && (
          <div
            className="animate-fade-up mt-4"
            style={{ animationDelay: "160ms" }}
          >
            <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink-400 rtl:tracking-normal">
              {n.potentialTitle}
            </div>
            <ul className="mt-2.5 flex flex-wrap gap-2">
              {gains.map((gain) => (
                <li
                  key={gain.category}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5"
                >
                  <span className="num text-[13px] font-bold text-signal-positive">
                    +{gain.points}
                  </span>
                  <span className="text-[13px] text-ink-600">
                    {locale === "ar" ? gain.label.ar : gain.label.en}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </header>
  );
}
