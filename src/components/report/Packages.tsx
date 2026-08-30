"use client";

import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";

import { useLocale } from "@/lib/i18n/context";
import { formatPrice, type ServicePackage } from "@/lib/packages/client";

/**
 * The three service tiers.
 *
 * Prices come from the database, never from this file. A tier with no price
 * configured renders "price on request" and a contact CTA rather than a
 * fabricated figure or a checkout that cannot complete.
 *
 * One tier is marked recommended by the owner, and a second badge marks the
 * tier this particular analysis points at. When they are the same tier the
 * personalised badge wins, because "recommended for you" is a claim the
 * report has just spent a page substantiating.
 */

interface PackagesProps {
  packages: ServicePackage[];
  recommendedForYou: string;
  token: string;
  onSelect: (packageId: string) => void;
}

export function Packages({
  packages,
  recommendedForYou,
  token,
  onSelect,
}: PackagesProps) {
  const { t, locale } = useLocale();
  const n = t.narrative;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [enquired, setEnquired] = useState<string | null>(null);

  if (packages.length === 0) return null;

  const startCheckout = async (servicePackage: ServicePackage) => {
    onSelect(servicePackage.id);

    if (servicePackage.price === null) {
      // No price is configured, so there is nothing to charge and no checkout
      // to open. The interest is still recorded — the admin sees
      // `package_selected` on the lead — and the candidate is told what
      // happens next rather than left with a button that did nothing.
      setEnquired(servicePackage.id);
      return;
    }

    setPending(servicePackage.id);
    setError(false);

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          packageId: servicePackage.id,
          locale,
        }),
      });

      if (!response.ok) throw new Error("checkout failed");

      const data = (await response.json()) as { url?: string };
      if (!data.url) throw new Error("no checkout url");

      window.location.href = data.url;
    } catch {
      setError(true);
      setPending(null);
    }
  };

  return (
    <div>
      <div className="grid gap-3 lg:grid-cols-3 lg:gap-4">
        {packages.map((servicePackage, index) => {
          const personalised = servicePackage.id === recommendedForYou;
          const highlighted = personalised || servicePackage.isRecommended;
          const features =
            locale === "ar"
              ? servicePackage.featuresAr
              : servicePackage.features;

          return (
            <div
              key={servicePackage.id}
              className={`animate-fade-up flex flex-col rounded-2xl border p-5 sm:p-6 ${
                highlighted
                  ? "border-ink-900 bg-white shadow-lift"
                  : "border-ink-200/70 bg-white shadow-card"
              }`}
              style={{ animationDelay: `${index * 70}ms` }}
            >
              {highlighted && (
                <span className="mb-3 inline-flex w-fit rounded-full bg-ink-900 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-white rtl:tracking-normal">
                  {personalised
                    ? n.packageRecommendedForYou
                    : n.packageRecommended}
                </span>
              )}

              <h3 className="text-[17px] font-bold text-ink-900">
                {locale === "ar" ? servicePackage.nameAr : servicePackage.name}
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-500">
                {locale === "ar"
                  ? servicePackage.taglineAr
                  : servicePackage.tagline}
              </p>

              <div className="mt-4 flex items-baseline gap-2">
                {servicePackage.price === null ? (
                  <span className="text-[15px] font-semibold text-ink-700">
                    {n.packagePriceOnRequest}
                  </span>
                ) : (
                  <>
                    <span className="num text-[1.75rem] font-bold text-ink-900">
                      {formatPrice(
                        servicePackage.price,
                        servicePackage.currency,
                        locale,
                      )}
                    </span>
                    {servicePackage.compareAt !== null && (
                      <span className="num text-[13px] text-ink-400 line-through">
                        {formatPrice(
                          servicePackage.compareAt,
                          servicePackage.currency,
                          locale,
                        )}
                      </span>
                    )}
                  </>
                )}
              </div>

              <div className="mt-5 flex-1">
                <div className="eyebrow">{n.packageIncludes}</div>
                <ul className="mt-2.5 space-y-2">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal-positive"
                        aria-hidden="true"
                      />
                      <span className="text-[13px] leading-relaxed text-ink-600">
                        {feature}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => void startCheckout(servicePackage)}
                disabled={pending !== null}
                className={`group mt-6 w-full ${
                  highlighted ? "btn-primary" : "btn-secondary"
                }`}
              >
                {pending === servicePackage.id
                  ? n.packageOpening
                  : servicePackage.price === null
                    ? n.packageContact
                    : (locale === "ar"
                        ? servicePackage.ctaLabelAr
                        : servicePackage.ctaLabel) || n.packageCta}
                {pending !== servicePackage.id && (
                  <ArrowRight
                    className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {enquired && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-accent-200 bg-accent-50/50 px-4 py-3 text-[13px] leading-relaxed text-ink-700"
        >
          {n.packageEnquired}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-signal-critical/25 bg-signal-critical/5 px-4 py-3 text-[13px] leading-relaxed text-ink-700"
        >
          {n.packageError}
        </p>
      )}
    </div>
  );
}
