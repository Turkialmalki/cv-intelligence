"use client";

import { useLocale } from "@/lib/i18n/context";
import type { Recommendation as RecommendationCopy } from "@/lib/report/narrative";

/**
 * The personal recommendation.
 *
 * Written in the first person because it is a recommendation from the person
 * who will do the work, and because the alternative — an impersonal "the
 * system suggests" — is exactly the generated-report tone the rest of the
 * page avoids. The tier it points at follows the diagnosis: a CV that does
 * not need a rewrite is told so.
 */
export function Recommendation({ copy }: { copy: RecommendationCopy }) {
  const { t, locale } = useLocale();
  const n = t.narrative;

  return (
    <div className="animate-fade-up rounded-3xl bg-ink-900 p-6 sm:p-9">
      <p className="eyebrow !text-ink-400">{n.recommendationEyebrow}</p>
      <h2 className="mt-2.5 text-2xl font-bold text-white sm:text-[1.75rem]">
        {n.recommendationTitle}
      </h2>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-ink-300 sm:text-base">
        {locale === "ar" ? copy.body.ar : copy.body.en}
      </p>
    </div>
  );
}
