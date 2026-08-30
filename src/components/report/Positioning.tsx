"use client";

import { ArrowDown } from "lucide-react";

import { useLocale } from "@/lib/i18n/context";
import type {
  GapAnalysis,
  Positioning as PositioningCopy,
} from "@/lib/report/narrative";

/**
 * Positioning analysis.
 *
 * Two claims, carefully bounded. "How your CV may currently be perceived" is
 * a statement about how the document reads — not a prediction of what any
 * particular recruiter will do, which nobody can honestly make. The note
 * under it says so in as many words.
 */
export function PerceptionPanel({ copy }: { copy: PositioningCopy }) {
  const { t, locale } = useLocale();
  const n = t.narrative;
  const pick = (value: { en: string; ar: string }) =>
    locale === "ar" ? value.ar : value.en;

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
      <div className="animate-fade-up card p-5 sm:p-6">
        <h3 className="text-[15px] font-bold text-ink-900">
          {n.perspectiveTitle}
        </h3>
        <p className="mt-3 text-[14px] leading-relaxed text-ink-600">
          {pick(copy.current)}
        </p>
      </div>

      <div
        className="animate-fade-up card border-accent-200 bg-accent-50/40 p-5 sm:p-6"
        style={{ animationDelay: "80ms" }}
      >
        <h3 className="text-[15px] font-bold text-ink-900">
          {n.perspectiveStrongerTitle}
        </h3>
        <p className="mt-3 text-[14px] leading-relaxed text-ink-700">
          {pick(copy.stronger)}
        </p>
      </div>

      <p className="text-[12px] leading-relaxed text-ink-400 lg:col-span-2">
        {n.perspectiveNote}
      </p>
    </div>
  );
}

/**
 * The current-versus-target gap.
 *
 * Two stacked columns rather than a chart: the point is the difference in
 * vocabulary, and a bar chart of keyword counts would obscure exactly the
 * thing the candidate needs to see. When no job description was supplied the
 * comparison is labelled as general rather than presented as a match.
 */
export function GapPanel({ gap }: { gap: GapAnalysis }) {
  const { t } = useLocale();
  const n = t.narrative;

  return (
    <div>
      <div className="animate-fade-up card overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="eyebrow">{n.gapCurrent}</div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {gap.current.map((item) => (
              <li
                key={item}
                className="rounded-lg border border-ink-200 bg-ink-50/60 px-2.5 py-1.5 text-[13px] text-ink-600"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="grid place-items-center border-y border-ink-200/70 bg-ink-50/40 py-2.5">
          <ArrowDown className="h-4 w-4 text-ink-300" aria-hidden="true" />
        </div>

        <div className="bg-accent-50/40 p-5 sm:p-6">
          <div className="eyebrow text-accent-700">{n.gapTarget}</div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {gap.target.map((item) => (
              <li
                key={item}
                className="rounded-lg border border-accent-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-ink-900"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
        {gap.roleSpecific ? n.gapSpecific : n.gapGeneric}
      </p>
    </div>
  );
}
