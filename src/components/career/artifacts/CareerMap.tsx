import type { CareerMap as CareerMapData } from "@/lib/career/artifacts";

/**
 * The career, drawn.
 *
 * Its job is recognition rather than analysis. Someone who moved from service
 * into supervision into people work usually cannot see the line until it is
 * drawn for them, and once they can, the proposed positioning reads as
 * something their own history already argued for rather than something we
 * asserted.
 *
 * The final node is visually and textually separated from the stages. It is
 * the one place a reader could mistake a recommendation for a fact about
 * their past, and the diagram's own shape is what would cause the mistake.
 */
export function CareerMap({
  map,
  isArabic,
}: {
  map: CareerMapData;
  isArabic: boolean;
}) {
  if (map.stages.length === 0) return null;

  const pick = (en: string, ar: string) => (isArabic ? ar : en);

  return (
    <div>
      <ol className="relative space-y-0">
        {map.stages.map((stage, index) => (
          <li key={`${stage.label}-${index}`} className="relative flex gap-5 pb-8 last:pb-0">
            {/* Rail */}
            <div className="relative flex w-4 shrink-0 justify-center">
              <span
                className="absolute top-1.5 z-10 h-2.5 w-2.5 rounded-full bg-ink-300 ring-4 ring-canvas-50"
                aria-hidden="true"
              />
              <span
                className="absolute top-1.5 h-full w-px bg-ink-200"
                aria-hidden="true"
              />
            </div>

            <div className="min-w-0 pb-1">
              <p className="text-[16px] font-bold leading-snug text-ink-900 sm:text-[18px]">
                {stage.label}
              </p>
              <p className="mt-0.5 text-[13px] text-ink-500">
                {[stage.organization, stage.dateText]
                  .filter(Boolean)
                  .join("  ·  ")}
              </p>
            </div>
          </li>
        ))}

        {/* The proposal. Marked as one. */}
        {map.destination && (
          <li className="relative flex gap-5">
            <div className="relative flex w-4 shrink-0 justify-center">
              <span
                className="absolute top-1.5 z-10 h-2.5 w-2.5 rounded-full bg-brand-600 ring-4 ring-canvas-50"
                aria-hidden="true"
              />
            </div>

            <div className="min-w-0">
              <p className="eyebrow-brand">
                {pick("Where this points", "إلى أين يشير هذا")}
              </p>
              <p className="mt-1.5 text-[17px] font-bold leading-snug text-ink-900 sm:text-[20px]">
                {map.destination}
              </p>
              <p className="mt-1.5 text-[13px] text-ink-500">
                {pick(
                  "A proposal based on the roles above — not a title you have held.",
                  "اقتراح مبني على الأدوار أعلاه — وليس مسمى شغلتِه من قبل.",
                )}
              </p>
            </div>
          </li>
        )}
      </ol>
    </div>
  );
}
