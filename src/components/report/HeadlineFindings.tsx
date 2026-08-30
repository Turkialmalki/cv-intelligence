"use client";

import { useLocale } from "@/lib/i18n/context";
import type { HeadlineFinding } from "@/lib/report/narrative";

/**
 * The three insights the report leads with.
 *
 * Numbered rather than bulleted, and given room to breathe: these are the
 * findings the rest of the page argues from, and burying them in a list of
 * twenty would be the fastest way to make an accurate report feel generic.
 *
 * Every word here comes from the engine, which only ever writes about text it
 * actually found. The evidence line is verbatim from the candidate's CV.
 */
export function HeadlineFindings({
  findings,
}: {
  findings: HeadlineFinding[];
}) {
  const { t } = useLocale();
  const n = t.narrative;

  return (
    <div className="grid gap-3 sm:gap-4">
      {findings.map((finding, index) => (
        <article
          key={finding.id}
          className="animate-fade-up card p-5 sm:p-7"
          style={{ animationDelay: `${index * 60}ms` }}
        >
          <div className="flex items-baseline gap-3">
            <span className="num text-[13px] font-bold text-ink-300">
              {String(finding.rank).padStart(2, "0")}
            </span>
            <h3 className="text-[17px] font-bold leading-snug text-ink-900 sm:text-xl">
              {finding.title}
            </h3>
          </div>

          <p className="mt-3 text-[14px] leading-relaxed text-ink-600 sm:text-[15px]">
            {finding.description}
          </p>

          {finding.evidence && (
            <figure className="mt-4 border-s-2 border-ink-200 ps-4">
              <figcaption className="eyebrow">{n.findingEvidence}</figcaption>
              <blockquote className="mt-1.5 text-[14px] leading-relaxed text-ink-500">
                “{finding.evidence}”
              </blockquote>
            </figure>
          )}

          <div className="mt-4 rounded-xl bg-ink-50/70 p-3.5">
            <div className="eyebrow">{n.findingFix}</div>
            <p className="mt-1 text-[14px] leading-relaxed text-ink-700">
              {finding.recommendation}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}
