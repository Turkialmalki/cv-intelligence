import { Lock } from "lucide-react";

import type { CVDocument } from "@/lib/career/artifacts";

/**
 * The prospect's CV, as it would be rebuilt.
 *
 * The one place in the preview where the person sees the deliverable rather
 * than a description of it, so it is drawn as a document: A4 proportions,
 * print margins, squared corners, no card chrome. Anything that made it look
 * like a web component — rounded borders, progress bars, skill meters, icons
 * against every heading — would undo the entire point, which is that this is
 * a thing they could hand to an employer.
 *
 * ATS-safe by construction: one column, real headings in document order, no
 * text inside images, skills as comma-separated text rather than chips, and
 * no photo. That is not decoration — a two-column CV with a portrait is the
 * single most common reason a good candidate is never read.
 */

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-500">
      {children}
    </h3>
  );
}

export function CVPreview({
  cv,
  uiLocale,
  className = "",
}: {
  cv: CVDocument;
  /**
   * The language the *reader* is browsing in.
   *
   * Distinct from `cv.language`, which is the language the person's own
   * career is written in. The document's own headings follow the document —
   * you do not machine-translate somebody's CV — but the commercial chrome
   * wrapped around it is ours, and on an Arabic page it should be Arabic.
   */
  uiLocale: "en" | "ar";
  className?: string;
}) {
  const isArabic = cv.language === "ar";
  const pick = (en: string, ar: string) => (isArabic ? ar : en);

  const heldBack =
    cv.remaining.roles + cv.remaining.bullets + cv.remaining.achievements;

  return (
    <div
      dir={cv.dir}
      className={`sheet paper-edge relative mx-auto w-full max-w-[620px] ${className}`}
    >
      <div className="px-7 pb-0 pt-9 sm:px-12 sm:pt-14">
        {/* ---------------- Letterhead ---------------- */}
        <header>
          {cv.name ? (
            <h2
              className={`text-[26px] leading-[1.1] text-ink-900 sm:text-[32px] ${
                isArabic
                  ? "font-bold"
                  : "font-serif font-semibold tracking-[0.01em]"
              }`}
            >
              {cv.name}
            </h2>
          ) : (
            // The name is never guessed. A sheet without one is still a
            // useful preview; an invented name is not.
            <div className="h-8 w-52 rounded bg-ink-100" aria-hidden="true" />
          )}

          {cv.headline && (
            <p className="mt-2 text-[13px] font-semibold leading-snug text-brand-700 sm:text-[14px]">
              {cv.headline}
            </p>
          )}

          {cv.contact.length > 0 && (
            <p className="mt-2.5 text-[11.5px] text-ink-500">
              {cv.contact.join("  ·  ")}
            </p>
          )}
        </header>

        <div className="my-6 h-px w-full bg-ink-900/85" />

        {/* ---------------- Profile ---------------- */}
        {cv.summary && (
          <section className="mb-7">
            <SectionLabel>
              {pick("Professional profile", "الملخص المهني")}
            </SectionLabel>
            <p className="text-[12.5px] leading-[1.65] text-ink-700">
              {cv.summary}
            </p>
          </section>
        )}

        {/* ---------------- Experience ---------------- */}
        {(cv.experience.length > 0 || cv.lockedExperience.length > 0) && (
          <section className="mb-7">
            <SectionLabel>{pick("Experience", "الخبرة العملية")}</SectionLabel>

            {cv.experience.map((role, index) => (
              <article key={`${role.title}-${index}`} className="mb-5 last:mb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <h4 className="text-[13px] font-bold text-ink-900">
                    {role.title ?? role.organization}
                  </h4>
                  {role.dateText && (
                    <span className="num shrink-0 text-[11px] font-medium text-ink-500">
                      {role.dateText}
                    </span>
                  )}
                </div>

                {role.organization && role.title && (
                  <p className="mt-0.5 text-[12px] font-medium text-ink-600">
                    {role.organization}
                    {role.location ? ` · ${role.location}` : ""}
                  </p>
                )}

                <ul className="mt-2 space-y-1.5">
                  {role.bullets.map((bullet, bulletIndex) => (
                    <li
                      key={bulletIndex}
                      className="relative ps-4 text-[12.5px] leading-[1.6] text-ink-700"
                    >
                      <span
                        className={`absolute start-0 top-[0.62em] h-1 w-1 rounded-full ${
                          bullet.rewritten ? "bg-brand-500" : "bg-ink-300"
                        }`}
                        aria-hidden="true"
                      />
                      {bullet.text}
                    </li>
                  ))}
                </ul>
              </article>
            ))}

            {/*
              Roles beyond the first appear as real headers with no bullets.
              The structure is the person's own fact and costs nothing to
              show; the rewriting is the work being sold and was never sent
              to the browser, so there is nothing here to un-blur.
            */}
            {cv.lockedExperience.map((role, index) => (
              <article
                key={`locked-${index}`}
                className="mb-4 mt-5 first:mt-0 last:mb-0"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <h4 className="text-[13px] font-bold text-ink-900">
                    {role.title ?? role.organization}
                  </h4>
                  {role.dateText && (
                    <span className="num shrink-0 text-[11px] font-medium text-ink-500">
                      {role.dateText}
                    </span>
                  )}
                </div>
                {role.organization && role.title && (
                  <p className="mt-0.5 text-[12px] font-medium text-ink-600">
                    {role.organization}
                  </p>
                )}
                <div className="mt-2.5 space-y-1.5" aria-hidden="true">
                  <div className="h-[7px] w-[92%] rounded-full bg-ink-100" />
                  <div className="h-[7px] w-[78%] rounded-full bg-ink-100" />
                  <div className="h-[7px] w-[85%] rounded-full bg-ink-100" />
                </div>
              </article>
            ))}
          </section>
        )}

        {/* ---------------- Skills ---------------- */}
        {cv.skills.length > 0 && (
          <section className="mb-7">
            <SectionLabel>{pick("Skills", "المهارات")}</SectionLabel>
            {/* Plain text, not chips: chips are div soup to a parser. */}
            <p className="text-[12.5px] leading-[1.7] text-ink-700">
              {cv.skills.join("  ·  ")}
            </p>
          </section>
        )}

        {/* ---------------- Education ---------------- */}
        {cv.education.length > 0 && (
          <section className="mb-7">
            <SectionLabel>{pick("Education", "التعليم")}</SectionLabel>
            {cv.education.map((entry, index) => (
              <div key={index} className="mb-2 last:mb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-[12.5px] font-semibold text-ink-900">
                    {entry.credential ?? entry.institution}
                  </p>
                  {entry.year && (
                    <span className="num text-[11px] text-ink-500">
                      {entry.year}
                    </span>
                  )}
                </div>
                {entry.credential && entry.institution && (
                  <p className="text-[12px] text-ink-600">{entry.institution}</p>
                )}
              </div>
            ))}
          </section>
        )}

        {cv.certifications.length > 0 && (
          <section className="mb-8">
            <SectionLabel>{pick("Certifications", "الشهادات")}</SectionLabel>
            {cv.certifications.slice(0, 3).map((entry, index) => (
              <div
                key={index}
                className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 last:mb-0"
              >
                <p className="text-[12.5px] text-ink-800">{entry.name}</p>
                {entry.year && (
                  <span className="num text-[11px] text-ink-500">{entry.year}</span>
                )}
              </div>
            ))}
          </section>
        )}
      </div>

      {/* ---------------- The page ends ---------------- */}
      {heldBack > 0 && (
        <div className="relative">
          {/* A few ghost lines so the sheet reads as continuing, not cut off. */}
          <div
            className="lock-veil space-y-2 px-7 pb-10 sm:px-12"
            aria-hidden="true"
          >
            <div className="h-[7px] w-[70%] rounded-full bg-ink-100" />
            <div className="h-[7px] w-[88%] rounded-full bg-ink-100" />
            <div className="h-[7px] w-[54%] rounded-full bg-ink-100" />
          </div>

          <div className="flex items-center justify-center gap-2 border-t border-ink-200/70 bg-canvas-100/80 px-6 py-3.5">
            <Lock className="h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
            <p className="text-[12px] font-semibold text-ink-600">
              {uiLocale === "ar"
                ? `يتبقّى ${cv.remaining.roles > 0 ? `${cv.remaining.roles} خبرة و` : ""}${cv.remaining.bullets} سطراً في النسخة الكاملة`
                : `${cv.remaining.roles > 0 ? `${cv.remaining.roles} more ${cv.remaining.roles === 1 ? "role" : "roles"} and ` : ""}${cv.remaining.bullets} more ${cv.remaining.bullets === 1 ? "line" : "lines"} in the full rebuild`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
