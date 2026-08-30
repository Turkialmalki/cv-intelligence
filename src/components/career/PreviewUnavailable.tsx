import { copyFor } from "./copy";

/**
 * What someone sees when a preview link no longer resolves.
 *
 * Deliberately not a 404. The person holding this URL was sent it by a human
 * and did nothing wrong; a blank error page in that situation reads as a
 * broken product. This is a server component so it renders in the language
 * the preview was prepared in without waiting for hydration.
 */
export function PreviewUnavailable({
  locale,
  variant = "gone",
}: {
  locale: "en" | "ar";
  /**
   * `gone` — the link expired or was withdrawn, and will not work again.
   * `temporary` — the lookup itself failed. The link is fine; retrying is
   * the right advice, and telling this reader it is expired would be false.
   */
  variant?: "gone" | "temporary";
}) {
  const t = copyFor(locale);

  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-white px-6"
      dir={locale === "ar" ? "rtl" : "ltr"}
      lang={locale}
    >
      <div className="max-w-md text-center">
        <h1 className="text-[24px] font-bold tracking-[-0.02em] text-ink-900 sm:text-[28px]">
          {variant === "temporary" ? t.temporaryTitle : t.unavailableTitle}
        </h1>
        <p className="mt-4 text-[16px] leading-relaxed text-ink-500">
          {variant === "temporary" ? t.temporaryBody : t.unavailableBody}
        </p>
      </div>
    </div>
  );
}
