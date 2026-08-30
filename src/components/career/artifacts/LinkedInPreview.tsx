import { Lock } from "lucide-react";

import type { LinkedInConcept } from "@/lib/career/artifacts";
import type { CareerVisualTheme } from "@/lib/career/visualTheme";

import { CareerGraphic } from "../showroom/Graphic";
import { Monogram } from "./Monogram";

/**
 * The LinkedIn concept.
 *
 * Recognisably the shape of a profile without being a clone of one — a cover
 * band, an overlapping avatar, a headline, an About. It has to be familiar
 * enough that the person reads it as *their* profile and distinct enough that
 * it is obviously a recommendation, which is why the frame carries a label
 * saying so and no LinkedIn mark appears anywhere.
 *
 * The current headline is shown struck through above the proposed one. That
 * comparison is the entire argument of this section and it costs one line.
 */
export function LinkedInPreview({
  linkedin,
  hue,
  theme,
  seed,
  imageUrl,
  uiLocale,
  className = "",
}: {
  linkedin: LinkedInConcept;
  hue: number;
  /** Per-person art direction. The cover is painted from it. */
  theme: CareerVisualTheme;
  seed: string;
  /**
   * A real photograph, when the application legitimately has one. Never a
   * stock portrait and never a generated face: this sits beside the person's
   * real name, which makes it the worst place in the product to fabricate.
   */
  imageUrl: string | null;
  /** The reader's language, for our own chrome. See {@link CVPreview}. */
  uiLocale: "en" | "ar";
  className?: string;
}) {
  const isArabic = linkedin.language === "ar";
  const pick = (en: string, ar: string) => (isArabic ? ar : en);

  return (
    <div
      dir={isArabic ? "rtl" : "ltr"}
      className={`overflow-hidden rounded-2xl border border-ink-200/70 bg-white shadow-lift ${className}`}
    >
      {/*
        The cover.

        A generated field keyed to the person's own career domain — never a
        stock photograph, and never the flat pastel rectangle this used to
        be, which read as an unfinished profile rather than a designed one.
      */}
      <div
        className="relative h-24 w-full overflow-hidden sm:h-32"
        style={{
          backgroundImage:
            "linear-gradient(115deg, var(--sr-primary), var(--sr-secondary) 70%)",
        }}
        aria-hidden="true"
      >
        <div className="absolute inset-0 text-white">
          <CareerGraphic
            style={theme.graphicStyle}
            seed={`${seed}-cover`}
            opacity={0.42}
          />
        </div>
      </div>

      <div className="px-5 pb-6 sm:px-8 sm:pb-8">
        <div className="-mt-10 sm:-mt-12">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={linkedin.name ?? "Profile photograph"}
              width={80}
              height={80}
              loading="lazy"
              decoding="async"
              className="h-20 w-20 rounded-full object-cover ring-4 ring-white"
              style={{ objectPosition: "50% 25%" }}
            />
          ) : (
            <Monogram
              initials={linkedin.initials}
              hue={hue}
              size={80}
              className="ring-4 ring-white"
            />
          )}
        </div>

        <div className="mt-3.5">
          {linkedin.name && (
            <h3 className="text-[20px] font-bold tracking-[-0.015em] text-ink-900 sm:text-[23px]">
              {linkedin.name}
            </h3>
          )}

          {linkedin.currentHeadline && (
            <p className="mt-1.5 text-[13px] leading-snug text-ink-400 line-through decoration-ink-300">
              {linkedin.currentHeadline}
            </p>
          )}

          {linkedin.proposedHeadline.trim() && (
            <p className="mt-1.5 text-[15px] font-semibold leading-snug text-ink-900 sm:text-[16px]">
              {linkedin.proposedHeadline}
            </p>
          )}

          {linkedin.location && (
            <p className="mt-1.5 text-[12.5px] text-ink-500">{linkedin.location}</p>
          )}
        </div>

        {linkedin.aboutVisible && (
          <section className="mt-6 border-t border-ink-200/70 pt-5">
            <h4 className="text-[13px] font-bold text-ink-900">
              {pick("About", "نبذة")}
            </h4>
            <p className="mt-2 text-[13px] leading-[1.65] text-ink-700">
              {linkedin.aboutVisible}
            </p>

            {linkedin.aboutTruncated && (
              <div className="mt-2 space-y-1.5 lock-veil" aria-hidden="true">
                <div className="h-[7px] w-[94%] rounded-full bg-ink-100" />
                <div className="h-[7px] w-[86%] rounded-full bg-ink-100" />
                <div className="h-[7px] w-[62%] rounded-full bg-ink-100" />
              </div>
            )}
          </section>
        )}

        {linkedin.experience.length > 0 && (
          <section className="mt-6 border-t border-ink-200/70 pt-5">
            <h4 className="text-[13px] font-bold text-ink-900">
              {pick("Experience", "الخبرات")}
            </h4>

            <div className="mt-3 space-y-4">
              {linkedin.experience.map((role, index) => (
                <div key={index} className="flex gap-3">
                  {/* Employer mark stand-in — never a scraped company logo. */}
                  <div
                    className="mt-0.5 h-9 w-9 shrink-0 rounded-md bg-ink-100"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold leading-snug text-ink-900">
                      {role.title ?? role.organization}
                    </p>
                    {role.organization && role.title && (
                      <p className="text-[12.5px] text-ink-600">
                        {role.organization}
                      </p>
                    )}
                    {role.dateText && (
                      <p className="num text-[11.5px] text-ink-400">
                        {role.dateText}
                      </p>
                    )}
                    {role.line && (
                      <p className="mt-1.5 text-[12.5px] leading-[1.6] text-ink-700">
                        {role.line}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {linkedin.featured.length > 0 && (
          <section className="mt-6 border-t border-ink-200/70 pt-5">
            <h4 className="text-[13px] font-bold text-ink-900">
              {pick("Top skills", "أبرز المهارات")}
            </h4>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {linkedin.featured.map((skill) => (
                <span
                  key={skill}
                  className="rounded-md bg-canvas-100 px-2.5 py-1 text-[12px] font-medium text-ink-700"
                >
                  {skill}
                </span>
              ))}
            </div>
          </section>
        )}
      </div>

      <p className="flex items-center gap-2 border-t border-ink-200/70 bg-canvas-50 px-5 py-3 text-[11.5px] text-ink-500 sm:px-8">
        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
        {uiLocale === "ar"
          ? "هذه توصية وليست ملفاً فعلياً. لا يتم تعديل أي شيء على لينكدإن."
          : "A recommendation, not a live profile. Nothing is changed on LinkedIn."}
      </p>
    </div>
  );
}
