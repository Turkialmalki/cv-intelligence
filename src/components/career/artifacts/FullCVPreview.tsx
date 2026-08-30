"use client";

import { useCallback, useEffect, useRef } from "react";

import type { ShowroomFullCV } from "@/lib/career/showroomContract";

/**
 * The whole rebuilt CV, readable and un-takeable.
 *
 * ## The mechanism
 *
 * Every other version of this page showed one role and locked the rest, which
 * makes the strongest argument the product has — *look at what your CV becomes*
 * — into a description of itself. This renders the entire document. The person
 * scrolls their own career, rewritten, and wants it.
 *
 * What they cannot do is get it out. Selection is off, copy and cut are
 * intercepted, the context menu is suppressed, print is blanked, and the
 * finished file only exists behind the export endpoint's entitlement check.
 *
 * ## On defeating this
 *
 * Anyone who opens devtools can read the DOM, and that is fine. The goal is
 * not to defeat an engineer — it cannot be, and pretending otherwise would
 * mean shipping something user-hostile in pursuit of a property the web does
 * not have. The goal is that the *ordinary* path to getting this document —
 * select all, ⌘C, paste into Word — does not work, and instead produces the
 * unlock prompt at the exact moment the person has demonstrated they want it.
 *
 * The security boundary is not here. It is `entitlement.ts`, enforced at the
 * export route, where the actual file is produced. This layer is conversion
 * design that happens to look like protection.
 *
 * ## Accessibility
 *
 * `user-select: none` does not affect screen readers — the text is real text
 * in document order, and assistive technology reads it normally. Keyboard
 * users can still navigate. What is blocked is bulk extraction, and no
 * blocking is done with images or obfuscated markup, both of which would make
 * the document genuinely unreadable to somebody who needs a reader.
 */

export type ExtractionAttempt = "copy" | "cut" | "contextmenu" | "print";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-500">
      {children}
    </h3>
  );
}

/**
 * The repeating preview mark.
 *
 * Drawn as a tiled SVG background rather than a single overlaid word, so that
 * a screenshot of any part of the document carries it. Low enough in contrast
 * to read past while reading the CV, high enough to survive a JPEG and to make
 * the capture obviously not a finished asset.
 *
 * `pointer-events: none` so it never interferes with scrolling, and
 * `aria-hidden` so it is not read aloud between every section.
 */
function Watermark({ label }: { label: string }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">
    <text x="150" y="90"
          font-family="Helvetica, Arial, sans-serif" font-size="13"
          font-weight="600" letter-spacing="1.5"
          fill="rgba(15,18,32,0.085)" text-anchor="middle"
          transform="rotate(-28 150 90)">${label}</text>
  </svg>`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 select-none"
      style={{
        backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`,
        backgroundRepeat: "repeat",
      }}
    />
  );
}

export function FullCVPreview({
  cv,
  uiLocale,
  watermarkLabel,
  onExtractionAttempt,
  intercept,
  className = "",
}: {
  /**
   * The narrowed payload, not the server document.
   *
   * Typed as `ShowroomFullCV` deliberately: it is a compile error for this
   * component to reach for `needsConfirmation`, `grounded` or a bullet's
   * `origin`, which is a stronger guarantee than remembering not to render
   * them. See `showroomContract.ts`.
   */
  cv: ShowroomFullCV;
  /**
   * The language the *reader* is browsing in — distinct from `cv.language`,
   * which is the language their career is written in. The document's own
   * headings follow the document; you do not machine-translate somebody's CV.
   */
  uiLocale: "en" | "ar";
  watermarkLabel: string;
  /**
   * Called when someone tries to extract the document.
   *
   * The caller decides what happens — in the showroom it opens the unlock
   * panel and records the attempt, which is the highest-intent signal the page
   * produces.
   */
  onExtractionAttempt: (attempt: ExtractionAttempt) => void;
  /**
   * Whether to intercept extraction at all.
   *
   * False once the person has bought the CV. They own the file; continuing to
   * fight their clipboard would be punishing them for having paid, and the
   * watermark comes off with it.
   */
  intercept?: boolean;
  className?: string;
}) {
  const guarded = intercept !== false;
  const isArabic = cv.language === "ar";
  const pick = (en: string, ar: string) => (isArabic ? ar : en);
  const surfaceRef = useRef<HTMLDivElement>(null);

  const block = useCallback(
    (attempt: ExtractionAttempt) => (event: { preventDefault: () => void }) => {
      event.preventDefault();
      onExtractionAttempt(attempt);
    },
    [onExtractionAttempt],
  );

  /*
   * Copy is intercepted on the document rather than on this element.
   *
   * A `copy` listener bound to the CV only fires when the selection is inside
   * it, and the selection that matters most — ⌘A, which anchors at the body —
   * is not. Listening at the document and checking whether the selection
   * overlaps this subtree catches both, and leaves copy working everywhere
   * else on the page.
   */
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !guarded) return;

    const selectionTouchesCV = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return false;
      for (let index = 0; index < selection.rangeCount; index += 1) {
        if (selection.getRangeAt(index).intersectsNode(surface)) return true;
      }
      return false;
    };

    const onCopy = (event: ClipboardEvent) => {
      if (!selectionTouchesCV()) return;
      event.preventDefault();
      /*
       * The clipboard is set rather than merely emptied.
       *
       * A silently failing ⌘C reads as a broken page; a clipboard that says
       * what happened and where to get the real thing is honest, and it turns
       * an attempted theft into the one message most likely to convert.
       */
      /*
       * In the reader's language, not the document's.
       *
       * The same distinction the headings make in reverse: the CV's own
       * sections follow `cv.language`, because you do not translate somebody's
       * career. This sentence is ours, addressed to whoever is holding the
       * page, so it follows `uiLocale`.
       */
      event.clipboardData?.setData(
        "text/plain",
        uiLocale === "ar"
          ? `هذه معاينة للسيرة الذاتية. افتحها عبر ${watermarkLabel} لتنزيل الملف كاملاً.`
          : `This CV is a preview. Unlock it at ${watermarkLabel} to download the full document.`,
      );
      onExtractionAttempt(event.type === "cut" ? "cut" : "copy");
    };

    // `beforeprint` covers ⌘P and the browser menu; the print stylesheet below
    // is what actually blanks the page, since a print can start without this
    // event in some engines.
    const onBeforePrint = () => onExtractionAttempt("print");

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    window.addEventListener("beforeprint", onBeforePrint);

    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      window.removeEventListener("beforeprint", onBeforePrint);
    };
  }, [onExtractionAttempt, watermarkLabel, uiLocale, guarded]);

  return (
    <div
      ref={surfaceRef}
      dir={cv.dir}
      data-cv-preview={guarded ? "true" : undefined}
      onContextMenu={guarded ? block("contextmenu") : undefined}
      onDragStart={guarded ? block("copy") : undefined}
      className={`sheet paper-edge relative mx-auto w-full max-w-[620px] ${guarded ? "select-none" : ""} ${className}`}
      style={
        guarded
          ? {
              // Belt and braces across engines. The CSS is trivially removed
              // in devtools, which is expected — see the note at the top of
              // this file.
              WebkitUserSelect: "none",
              MozUserSelect: "none",
              userSelect: "none",
              WebkitTouchCallout: "none",
            }
          : undefined
      }
    >
      {guarded ? <Watermark label={watermarkLabel} /> : null}

      <div className="relative px-7 pb-10 pt-9 sm:px-12 sm:pt-14">
        {/* ---------------- Letterhead ---------------- */}
        <header className="mb-7">
          {cv.name ? (
            <h2 className="text-[26px] font-black leading-[1.05] tracking-[-0.02em] text-ink-900 sm:text-[32px]">
              {cv.name}
            </h2>
          ) : null}
          {cv.headline ? (
            <p className="mt-1.5 text-[13.5px] font-semibold text-ink-600">
              {cv.headline}
            </p>
          ) : null}
          {cv.contact.length > 0 ? (
            <p className="mt-2 text-[11.5px] text-ink-500">
              {cv.contact.join(" · ")}
            </p>
          ) : null}
        </header>

        {/* ---------------- Summary ---------------- */}
        {cv.summary ? (
          <section className="mb-7">
            <SectionLabel>
              {pick("Professional Summary", "الملخص المهني")}
            </SectionLabel>
            <p className="text-[13px] leading-[1.65] text-ink-700">{cv.summary}</p>
          </section>
        ) : null}

        {/* ---------------- Experience ---------------- */}
        {cv.experience.length > 0 ? (
          <section className="mb-7">
            <SectionLabel>{pick("Experience", "الخبرة العملية")}</SectionLabel>
            <div className="space-y-5">
              {cv.experience.map((role, index) => (
                <article key={`${role.organization ?? "role"}-${index}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h4 className="text-[13.5px] font-bold text-ink-900">
                      {role.title ?? role.organization}
                    </h4>
                    {role.dateText ? (
                      <span className="num text-[11px] font-medium text-ink-500">
                        {role.dateText}
                      </span>
                    ) : null}
                  </div>
                  {role.title && role.organization ? (
                    <p className="text-[12px] font-medium text-ink-600">
                      {role.organization}
                      {role.location ? ` · ${role.location}` : ""}
                    </p>
                  ) : null}
                  {role.bullets.length > 0 ? (
                    <ul className="mt-2 space-y-1.5">
                      {role.bullets.map((bullet, bulletIndex) => (
                        <li
                          key={bulletIndex}
                          className="flex gap-2 text-[12.5px] leading-[1.6] text-ink-700"
                        >
                          <span aria-hidden="true" className="mt-[7px] block h-1 w-1 shrink-0 rounded-full bg-ink-400" />
                          <span>{bullet.text}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {/* ---------------- Skills ---------------- */}
        {cv.skills.length > 0 ? (
          <section className="mb-7">
            <SectionLabel>{pick("Skills", "المهارات")}</SectionLabel>
            {/* Comma-separated text, not chips: an ATS reads this, a chip
                layout is where a good candidate stops being parseable. */}
            <p className="text-[12.5px] leading-[1.7] text-ink-700">
              {cv.skills.join(" · ")}
            </p>
          </section>
        ) : null}

        {/* ---------------- Education ---------------- */}
        {cv.education.length > 0 ? (
          <section className="mb-7">
            <SectionLabel>{pick("Education", "التعليم")}</SectionLabel>
            <div className="space-y-2">
              {cv.education.map((entry, index) => (
                <div key={index} className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-[12.5px] text-ink-700">
                    <span className="font-semibold text-ink-900">
                      {entry.credential ?? entry.institution}
                    </span>
                    {entry.credential && entry.institution
                      ? ` — ${entry.institution}`
                      : ""}
                  </p>
                  {entry.year ? (
                    <span className="num text-[11px] text-ink-500">{entry.year}</span>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* ---------------- Certifications ---------------- */}
        {cv.certifications.length > 0 ? (
          <section className="mb-7">
            <SectionLabel>{pick("Certifications", "الشهادات")}</SectionLabel>
            <div className="space-y-1.5">
              {cv.certifications.map((entry, index) => (
                <p key={index} className="text-[12.5px] text-ink-700">
                  <span className="font-semibold text-ink-900">{entry.name}</span>
                  {entry.issuer ? ` — ${entry.issuer}` : ""}
                  {entry.year ? ` (${entry.year})` : ""}
                </p>
              ))}
            </div>
          </section>
        ) : null}

        {/* ---------------- Achievements ---------------- */}
        {cv.achievements.length > 0 ? (
          <section>
            <SectionLabel>{pick("Achievements", "الإنجازات")}</SectionLabel>
            <ul className="space-y-1.5">
              {cv.achievements.map((entry, index) => (
                <li
                  key={index}
                  className="flex gap-2 text-[12.5px] leading-[1.6] text-ink-700"
                >
                  <span aria-hidden="true" className="mt-[7px] block h-1 w-1 shrink-0 rounded-full bg-ink-400" />
                  <span>{entry}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
