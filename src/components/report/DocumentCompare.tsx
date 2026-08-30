"use client";

import { Lightbulb, Lock } from "lucide-react";
import { useState } from "react";

import { useLocale } from "@/lib/i18n/context";
import {
  PREVIEW_FLAG_LABELS,
  type DocumentPreview,
  type PreviewSection,
} from "@/lib/report/documentPreview";

/**
 * Your CV, next to what it could be.
 *
 * Rendered as two documents rather than two lists, because the point is the
 * shape of the page as much as the words on it — the whitespace, the section
 * order, the density of a bullet. A recruiter's first impression is visual,
 * and a comparison made of cards would not show that.
 *
 * Both sheets are built from the same extracted text. The left is verbatim
 * with the engine's own signals marked on the lines that cost points; the
 * right restructures the same content and never adds a fact to it.
 *
 * On a phone the two sheets become tabs. Two documents side by side at
 * 390px wide is unreadable, and most of these reports are opened on a phone.
 */

interface DocumentCompareProps {
  preview: DocumentPreview;
  /** The engine's estimated ceiling, shown on the rewritten side. */
  potentialScore: number;
  currentScore: number;
  onUnlock: () => void;
}

export function DocumentCompare({
  preview,
  potentialScore,
  currentScore,
  onUnlock,
}: DocumentCompareProps) {
  const { t, locale } = useLocale();
  const n = t.narrative;
  const [tab, setTab] = useState<"before" | "after">("before");

  const rtl = preview.language === "ar";

  return (
    <div>
      {/* Mobile tab switch. */}
      <div
        className="mb-4 inline-flex rounded-xl border border-ink-200 bg-white p-1 lg:hidden"
        role="tablist"
      >
        {(["before", "after"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`min-h-[38px] rounded-lg px-4 text-[13px] font-semibold transition-colors ${
              tab === key
                ? "bg-ink-900 text-white"
                : "text-ink-500 hover:text-ink-900"
            }`}
          >
            {key === "before" ? n.docBeforeTab : n.docAfterTab}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={tab === "before" ? "" : "hidden lg:block"}>
          <Sheet
            label={n.docBeforeTitle}
            caption={n.docBeforeCaption}
            score={currentScore}
            scoreLabel={n.docScoreNow}
            tone="before"
            rtl={rtl}
            preview={preview}
            sections={preview.before}
            locale={locale}
          />
        </div>

        <div className={tab === "after" ? "" : "hidden lg:block"}>
          <Sheet
            label={n.docAfterTitle}
            caption={n.docAfterCaption}
            score={potentialScore}
            scoreLabel={n.docScorePotential}
            tone="after"
            rtl={rtl}
            preview={preview}
            sections={preview.after}
            locale={locale}
            onUnlock={onUnlock}
          />
        </div>
      </div>

      <p className="mt-4 text-[12px] leading-relaxed text-ink-400">
        {n.docDisclaimer}
      </p>
    </div>
  );
}

function Sheet({
  label,
  caption,
  score,
  scoreLabel,
  tone,
  rtl,
  preview,
  sections,
  locale,
  onUnlock,
}: {
  label: string;
  caption: string;
  score: number;
  scoreLabel: string;
  tone: "before" | "after";
  rtl: boolean;
  preview: DocumentPreview;
  sections: PreviewSection[];
  locale: "en" | "ar";
  onUnlock?: () => void;
}) {
  const { t } = useLocale();
  const n = t.narrative;
  const isAfter = tone === "after";

  // Only the first opportunity is shown on the sheet. The sheet is a fixed
  // height and clipped, so every block added above the fold pushes the
  // candidate's actual CV lines out of view — on a phone, three of them would
  // leave a document preview showing almost no document. The rest are listed
  // in full in the line-by-line section below, which is not height-limited.
  const firstOpportunityId = sections
    .flatMap((section) => section.lines)
    .find((line) => line.opportunity)?.id;

  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="block text-[14px] font-bold text-ink-900">
            {label}
          </span>
          <span className="block text-[11px] text-ink-400">{caption}</span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="text-[11px] font-medium text-ink-400">
            {scoreLabel}
          </span>
          <span
            className={`num text-[15px] font-bold ${
              isAfter ? "text-signal-positive" : "text-ink-700"
            }`}
          >
            {score}
          </span>
        </span>
      </figcaption>

      {/* The sheet. Fixed aspect so both sides are the same height, with the
          content clipped rather than stretched — a document, not a card. */}
      <div
        className={`relative overflow-hidden rounded-xl border bg-white shadow-card ${
          isAfter ? "border-signal-positive/30" : "border-ink-200"
        }`}
      >
        <div
          dir={rtl ? "rtl" : "ltr"}
          className="h-[26rem] overflow-hidden p-5 sm:h-[30rem] sm:p-6"
          style={{ fontFamily: "var(--font-sans)" }}
        >
          {/* Document header */}
          {preview.contact.name && (
            <div className="border-b border-ink-100 pb-3">
              <div className="text-[15px] font-bold tracking-tight text-ink-900">
                {preview.contact.name}
              </div>
              {preview.contact.detail.length > 0 && (
                <div className="mt-1 text-[10px] leading-relaxed text-ink-400">
                  {preview.contact.detail.slice(0, 3).join(" · ")}
                </div>
              )}
            </div>
          )}

          <div className="mt-3 space-y-3.5">
            {sections.map((section, sectionIndex) => {
              // On the rewritten side everything past the first section is
              // the work being sold, so it is blurred — but the candidate has
              // already seen this content unblurred on the left.
              const locked = isAfter && sectionIndex > 0;

              return (
                <section
                  key={`${section.type}-${sectionIndex}`}
                  className={locked ? "select-none blur-[3px]" : undefined}
                  aria-hidden={locked}
                >
                  {/* A CV that never wrote a heading here does not get one
                      invented for it. */}
                  {section.heading && (
                    <h4
                      className={`text-[10px] font-bold uppercase tracking-[0.12em] ${
                        isAfter ? "text-signal-positive" : "text-ink-400"
                      } ${rtl ? "tracking-normal" : ""}`}
                    >
                      {section.heading}
                    </h4>
                  )}

                  {section.missing ? (
                    <p className="mt-1.5 rounded-md border border-dashed border-ink-200 px-2 py-1.5 text-[11px] text-ink-400">
                      {n.docMissingSection}
                    </p>
                  ) : (
                    <ul className="mt-1.5 space-y-1.5">
                      {section.lines.map((line) => (
                        <li
                          key={line.id}
                          className={`text-[11px] leading-relaxed ${
                            line.isBullet ? "flex gap-1.5" : ""
                          }`}
                        >
                          {line.isBullet && (
                            <span
                              className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-ink-300"
                              aria-hidden="true"
                            />
                          )}
                          <span className="min-w-0">
                            <span
                              className={
                                line.flags.length > 0
                                  ? "text-ink-500 decoration-signal-high/40 decoration-wavy underline-offset-[3px] [text-decoration-line:underline]"
                                  : line.changed
                                    ? "font-medium text-ink-900"
                                    : "text-ink-600"
                              }
                            >
                              {line.text}
                            </span>

                            {line.opportunity &&
                              line.id === firstOpportunityId && (
                              <span className="mt-1.5 flex items-start gap-1.5 rounded-md border border-dashed border-accent-400 bg-accent-50 px-2 py-1.5">
                                <Lightbulb
                                  className="mt-[2px] h-2.5 w-2.5 shrink-0 text-accent-800"
                                  aria-hidden="true"
                                />
                                <span className="min-w-0">
                                  <span className="block text-[9px] font-bold uppercase tracking-[0.12em] text-accent-800 rtl:tracking-normal">
                                    {n.docOpportunity}
                                  </span>
                                  <span className="mt-0.5 block text-[10px] leading-relaxed text-accent-800">
                                    {line.opportunity}
                                  </span>
                                </span>
                              </span>
                            )}

                            {line.flags.length > 0 && (
                              <span className="mt-1 flex flex-wrap gap-1">
                                {line.flags.map((flag) => (
                                  <span
                                    key={flag}
                                    className="rounded bg-signal-high/10 px-1.5 py-0.5 text-[9px] font-semibold text-signal-high"
                                  >
                                    {locale === "ar"
                                      ? PREVIEW_FLAG_LABELS[flag].ar
                                      : PREVIEW_FLAG_LABELS[flag].en}
                                  </span>
                                ))}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>

        {/* Fade the clipped edge so it reads as a page continuing, not as
            content that failed to load. */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-white to-transparent"
          aria-hidden="true"
        />

        {isAfter && preview.lockedSections > 0 && (
          <div className="absolute inset-x-0 bottom-0 p-4">
            <button
              type="button"
              onClick={onUnlock}
              className="btn-primary !min-h-[42px] w-full !text-[13px]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {n.docUnlock}
            </button>
          </div>
        )}
      </div>
    </figure>
  );
}
