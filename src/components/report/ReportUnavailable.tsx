"use client";

import { Clock } from "lucide-react";

import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { useLocale } from "@/lib/i18n/context";

/**
 * Shown when a report link is real but no longer active — revoked by the
 * admin, or past its expiry.
 *
 * Deliberately not a 404. The person holding this link was sent it, and
 * telling them it never existed would be both untrue and unhelpful.
 */
export function ReportUnavailable() {
  const { t } = useLocale();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader showCta={false} />
      <main className="flex flex-1 items-center justify-center px-5 py-20">
        <div className="max-w-sm text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-100 text-ink-500">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-xl font-bold text-ink-900">
            {t.narrative.unavailableTitle}
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-500">
            {t.narrative.unavailableBody}
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
