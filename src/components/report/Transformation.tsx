"use client";

import { ArrowRight, Lightbulb, Lock } from "lucide-react";

import { useLocale } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import type { TransformationPreview } from "@/lib/report/narrative";

/**
 * Before / after.
 *
 * The single most persuasive thing on the page, because it is the only part
 * that shows the work rather than describing it. Both columns are the
 * candidate's own content: the "before" is verbatim, and the "after" is a
 * restatement of the same facts. No employer, number, team size or outcome
 * is ever introduced — where a figure is missing, the rewrite says so with a
 * bracketed prompt instead of inventing one.
 *
 * The locked cards keep the candidate's real "before" line visible. What is
 * withheld is the rewriting work, not the diagnosis — the report has already
 * told them what is wrong, and blurring that after the fact would be a
 * manipulation the rest of the page does not need.
 */
export function Transformation({
  preview,
  onUnlock,
}: {
  preview: TransformationPreview;
  onUnlock: () => void;
}) {
  const { t } = useLocale();
  const n = t.narrative;

  if (preview.unlocked.length === 0) return null;

  return (
    <div className="space-y-3 sm:space-y-4">
      {preview.unlocked.map((line) => (
        <div key={line.id} className="animate-fade-up card overflow-hidden">
          <div className="grid md:grid-cols-2">
            <div className="border-b border-ink-200/70 p-5 md:border-b-0 md:border-e">
              <div className="eyebrow">{n.transformBefore}</div>
              <p className="mt-2.5 text-[14px] leading-relaxed text-ink-500">
                {line.original}
              </p>
            </div>
            <div className="bg-signal-positive/[0.035] p-5">
              <div className="eyebrow text-signal-positive">
                {n.transformAfter}
              </div>
              <p className="mt-2.5 text-[14px] font-medium leading-relaxed text-ink-900">
                {line.optimized}
              </p>
              {line.note && (
                <p className="mt-2.5 text-[12px] leading-relaxed text-ink-400">
                  {line.note}
                </p>
              )}
              {/* The rewrite above uses only the candidate's own facts. This
                  is the part that needs a number we do not have, kept
                  separate so the rewrite never reads as a filled-in
                  template. */}
              {line.opportunity && (
                <div className="mt-3 rounded-lg border border-dashed border-accent-400 bg-accent-50 p-3">
                  <div className="flex items-center gap-1.5">
                    <Lightbulb
                      className="h-3 w-3 shrink-0 text-accent-800"
                      aria-hidden="true"
                    />
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent-800 rtl:tracking-normal">
                      {n.docOpportunity}
                    </span>
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-accent-800">
                    {line.opportunity}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      ))}

      {preview.locked.map((line, index) => (
        <div
          key={line.id}
          className="animate-fade-up card-quiet overflow-hidden"
          style={{ animationDelay: `${index * 50}ms` }}
        >
          <div className="grid md:grid-cols-2">
            <div className="border-b border-ink-200/60 p-5 md:border-b-0 md:border-e">
              <div className="eyebrow">
                {fill(n.transformLockedTitle, { n: index + 2 })}
              </div>
              <p className="mt-2.5 text-[14px] leading-relaxed text-ink-500">
                {line.original}
              </p>
            </div>
            <div className="flex items-center gap-3 p-5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-200/70 text-ink-500">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <div className="text-[13px] font-semibold text-ink-700">
                  {n.transformLocked}
                </div>
                <p className="text-[13px] text-ink-500">
                  {n.transformLockedBody}
                </p>
              </div>
            </div>
          </div>
        </div>
      ))}

      {preview.locked.length > 0 && (
        <button
          type="button"
          onClick={onUnlock}
          className="btn-primary group w-full sm:w-auto"
        >
          {n.transformCta}
          <ArrowRight
            className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
}
