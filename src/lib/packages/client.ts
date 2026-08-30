/**
 * The client-visible half of the package model.
 *
 * `packages/index.ts` is server-only because it holds the service-role query.
 * The shape and the price formatter are needed in the browser too, so they
 * live here — no database access, nothing secret.
 */

export interface ServicePackage {
  id: string;
  name: string;
  nameAr: string;
  tagline: string;
  taglineAr: string;
  /** Null when no price has been configured yet — render "on request". */
  price: number | null;
  compareAt: number | null;
  currency: string;
  features: string[];
  featuresAr: string[];
  ctaLabel: string;
  ctaLabelAr: string;
  checkoutUrl: string | null;
  isRecommended: boolean;
  isUpsell: boolean;
  sortOrder: number;
}

export function formatPrice(
  amount: number,
  currency: string,
  locale: "en" | "ar",
): string {
  try {
    return new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}
