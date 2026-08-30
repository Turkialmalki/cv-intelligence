import type { PortfolioConcept } from "@/lib/career/artifacts";
import type { CareerVisualTheme } from "@/lib/career/visualTheme";

import { CareerGraphic } from "../showroom/Graphic";
import { Monogram } from "./Monogram";

/**
 * The personal site concept.
 *
 * Presented inside a browser frame so it reads as a site rather than another
 * section of this page. The hero changes shape with the persona — an
 * executive gets an editorial column, a designer gets a gallery, an engineer
 * gets a split — because a portfolio that looked the same for everyone would
 * announce that it was generated, and the whole persuasive claim of this
 * section is that it was made for them.
 *
 * Every count, every section name and the tagline are the person's own.
 * Nothing here is filled with sample projects.
 */


export function PortfolioPreview({
  portfolio,
  theme,
  seed,
  imageUrl,
  className = "",
}: {
  portfolio: PortfolioConcept;
  /** Per-person art direction. The hero band is painted from it. */
  theme: CareerVisualTheme;
  seed: string;
  /** Their real photograph, when there is one. Never a substitute. */
  imageUrl: string | null;
  className?: string;
}) {
  const isArabic = portfolio.language === "ar";
  const pick = (en: string, ar: string) => (isArabic ? ar : en);
  const { layout, display } = portfolio.style;

  const displayClass =
    display === "serif" && !isArabic
      ? "font-serif font-semibold tracking-[0.005em]"
      : display === "grotesk"
        ? "font-sans font-extrabold tracking-[-0.03em]"
        : "font-sans font-bold tracking-[-0.02em]";

  const heroWords = (
    <div className={isArabic ? "space-y-0.5" : "space-y-0"}>
      {portfolio.roleWords.map((word, index) => (
        <p
          key={word}
          className={`text-[24px] leading-[1.14] sm:text-[38px] ${displayClass} ${
            index === 0 ? "text-white" : "text-white/45"
          }`}
        >
          {word}
        </p>
      ))}
    </div>
  );

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-ink-200/70 bg-white shadow-lift ${className}`}
    >
      {/* Browser chrome */}
      <div
        className="flex items-center gap-2 border-b border-ink-200/70 bg-canvas-100 px-4 py-2.5"
        dir="ltr"
      >
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
        </span>
        <div className="mx-auto flex max-w-[60%] items-center gap-1.5 truncate rounded-md bg-white px-3 py-1 text-[11px] text-ink-400">
          {/*
            An illustrative address. It is deliberately not a live domain and
            not a claim that anything is published — the section copy says the
            same thing in words.
          */}
          <span className="truncate">
            {portfolio.name
              ? portfolio.name.toLowerCase().replace(/[^a-z]+/g, "")
              : "yourname"}
            .com
          </span>
        </div>
      </div>

      <div dir={portfolio.dir} className="bg-white">
        {/*
          The hero band.

          Dark, full bleed and carrying the person's own career graphic. The
          previous version was a white hero on a white card inside a white
          page — three nested sheets of paper with nothing between them, which
          is why the concept read as an empty template rather than as a site
          somebody would actually want to own.
        */}
        <div
          className="relative overflow-hidden"
          style={{
            backgroundImage:
              "linear-gradient(150deg, var(--sr-ground-raised), var(--sr-ground) 55%, color-mix(in srgb, var(--sr-primary) 55%, var(--sr-ground)) 100%)",
          }}
        >
          <div
            className="absolute inset-0 text-[color:var(--sr-accent)]"
            aria-hidden="true"
          >
            <CareerGraphic
              style={theme.graphicStyle}
              seed={`${seed}-site`}
              opacity={0.3}
            />
          </div>

          {/*
            Their real photograph, when there is one — set into the corner as
            a soft-edged plate rather than as a background, so it can never be
            mistaken for a stock hero image.
          */}
          {imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute -bottom-8 end-5 hidden h-44 w-44 rounded-full object-cover opacity-70 sm:block"
              style={{
                objectPosition: "50% 25%",
                maskImage:
                  "radial-gradient(closest-side, #000 55%, transparent 100%)",
                WebkitMaskImage:
                  "radial-gradient(closest-side, #000 55%, transparent 100%)",
              }}
            />
          )}

        {/* ---------------- Site nav ---------------- */}
        <div className="relative z-10 flex items-center justify-between gap-4 px-5 py-3.5 sm:px-9">
          <span className="text-[12px] font-bold uppercase tracking-[0.14em] text-white">
            {portfolio.initials ?? "—"}
          </span>
          <nav className="hidden gap-5 sm:flex">
            {portfolio.style.sections.slice(0, 4).map((id) => {
              const section = portfolio.sections.find((entry) => entry.id === id);
              const label =
                id === "contact"
                  ? pick("Contact", "تواصل")
                  : section
                    ? (isArabic ? section.labelAr : section.label)
                    : null;
              if (!label) return null;
              return (
                <span key={id} className="text-[12px] font-medium text-white/55">
                  {label}
                </span>
              );
            })}
          </nav>
        </div>

        {/* ---------------- Hero ---------------- */}
        <div className="relative z-10 px-5 py-9 sm:px-9 sm:py-14">
          {layout === "split" ? (
            <div className="flex flex-col gap-7 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                {portfolio.name && (
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">
                    {portfolio.name}
                  </p>
                )}
                {heroWords}
              </div>
              <Monogram
                initials={portfolio.initials}
                hue={portfolio.monogramHue}
                size={96}
                className="shrink-0"
              />
            </div>
          ) : layout === "editorial" ? (
            <div className="max-w-[34rem]">
              {portfolio.name && (
                <h3
                  className={`text-[27px] leading-[1.1] text-white sm:text-[40px] ${displayClass}`}
                >
                  {portfolio.name}
                </h3>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {portfolio.roleWords.map((word, index) => (
                  <span key={word} className="flex items-center gap-2.5">
                    {index > 0 && (
                      <span className="h-1 w-1 rounded-full bg-white/35" aria-hidden="true" />
                    )}
                    <span className="text-[13px] font-medium text-white/70 sm:text-[14px]">
                      {word}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : layout === "gallery" ? (
            <div>
              <div className="flex items-start gap-5">
                <Monogram
                  initials={portfolio.initials}
                  hue={portfolio.monogramHue}
                  size={64}
                />
                <div className="min-w-0 pt-1">
                  {portfolio.name && (
                    <h3 className={`text-[22px] text-white sm:text-[28px] ${displayClass}`}>
                      {portfolio.name}
                    </h3>
                  )}
                  {portfolio.location && (
                    <p className="mt-1 text-[12.5px] text-white/50">
                      {portfolio.location}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-6">{heroWords}</div>
            </div>
          ) : (
            <div>
              {portfolio.name && (
                <h3 className={`text-[26px] leading-tight text-white sm:text-[34px] ${displayClass}`}>
                  {portfolio.name}
                </h3>
              )}
              <div className="mt-4">{heroWords}</div>
            </div>
          )}

          {portfolio.tagline && (
            <p className="mt-7 max-w-[38rem] text-[14px] leading-[1.7] text-white/65 sm:text-[16px]">
              {portfolio.tagline}
            </p>
          )}

          {portfolio.highlights.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-1.5">
              {portfolio.highlights.map((highlight) => (
                <span
                  key={highlight}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-[11.5px] font-semibold text-white/85 ring-1 ring-white/15"
                >
                  {highlight}
                </span>
              ))}
            </div>
          )}
        </div>

        </div>

        {/* ---------------- Selected work ---------------- */}
        {portfolio.selectedWork.length > 0 && (
          <div className="border-t border-ink-100 px-5 py-7 sm:px-9">
            <h4 className="mb-4 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-400">
              {pick("Experience", "الخبرات")}
            </h4>
            <div className="space-y-3.5">
              {portfolio.selectedWork.map((entry, index) => (
                <div
                  key={index}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-ink-100 pb-3.5 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-ink-900">
                      {entry.title ?? entry.organization}
                    </p>
                    {entry.organization && entry.title && (
                      <p className="text-[12.5px] text-ink-500">
                        {entry.organization}
                      </p>
                    )}
                  </div>
                  {entry.dateText && (
                    <span className="num shrink-0 text-[11.5px] text-ink-400">
                      {entry.dateText}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ---------------- Real counts ---------------- */}
        {portfolio.sections.length > 0 && (
          <div className="flex flex-wrap gap-x-9 gap-y-4 border-t border-ink-100 px-5 py-6 sm:px-9">
            {portfolio.sections.map((section) => (
              <div key={section.id}>
                <div className="num text-[19px] font-bold text-ink-900">
                  {section.count}
                </div>
                <div className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-400">
                  {isArabic ? section.labelAr : section.label}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
