import "server-only";

import { z } from "zod";

import { tryGetServiceClient } from "../supabase/admin";
import type { ServicePackage } from "./client";

/**
 * Service packages.
 *
 * Pricing is database-owned. Nothing in the UI knows a number; every price
 * rendered anywhere in the product comes from here. A package whose price is
 * still 0 is treated as "price on request" and the UI shows no figure at all,
 * rather than inventing one.
 *
 * The three canonical ids are pinned in code because the recommendation
 * engine and the upsell chain reference them by name. Their content and
 * pricing are not.
 */

export { PACKAGE_IDS, isPackageId, type PackageId } from "./ids";

const packageRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  name_ar: z.string(),
  tagline: z.string(),
  tagline_ar: z.string(),
  price: z.coerce.number().min(0),
  compare_at: z.coerce.number().min(0).nullable(),
  currency: z.string(),
  features: z.array(z.string()),
  features_ar: z.array(z.string()),
  cta_label: z.string(),
  cta_label_ar: z.string(),
  checkout_url: z.string().nullable(),
  is_recommended: z.boolean(),
  is_upsell: z.boolean(),
  sort_order: z.number(),
});

export type { ServicePackage } from "./client";

function toPackage(row: z.infer<typeof packageRowSchema>): ServicePackage {
  return {
    id: row.id,
    name: row.name,
    nameAr: row.name_ar,
    tagline: row.tagline,
    taglineAr: row.tagline_ar,
    price: row.price > 0 ? row.price : null,
    compareAt: row.compare_at && row.compare_at > 0 ? row.compare_at : null,
    currency: row.currency,
    features: row.features,
    featuresAr: row.features_ar,
    ctaLabel: row.cta_label,
    ctaLabelAr: row.cta_label_ar,
    checkoutUrl: row.checkout_url?.trim() ? row.checkout_url.trim() : null,
    isRecommended: row.is_recommended,
    isUpsell: row.is_upsell,
    sortOrder: row.sort_order,
  };
}

/**
 * Loads the active packages, ordered as the report should display them.
 *
 * Returns an empty list when the database is unreachable. The report handles
 * that by hiding the pricing section entirely — showing tiers with no prices
 * and no working CTA would be worse than showing nothing.
 */
export async function getServicePackages(options: {
  includeUpsells?: boolean;
} = {}): Promise<ServicePackage[]> {
  const supabase = tryGetServiceClient();
  if (!supabase) return [];

  try {
    let query = supabase
      .from("service_packages")
      .select(
        `id, name, name_ar, tagline, tagline_ar, price, compare_at, currency,
         features, features_ar, cta_label, cta_label_ar, checkout_url,
         is_recommended, is_upsell, sort_order`,
      )
      .eq("active", true)
      .order("sort_order", { ascending: true });

    if (!options.includeUpsells) query = query.eq("is_upsell", false);

    const { data, error } = await query;
    if (error || !data) {
      if (error) console.error("[packages] query failed", error);
      return [];
    }

    return data
      .map((row) => packageRowSchema.safeParse(row))
      .filter(
        (parsed): parsed is { success: true; data: z.infer<typeof packageRowSchema> } =>
          parsed.success,
      )
      .map((parsed) => toPackage(parsed.data));
  } catch (error) {
    console.error("[packages] getServicePackages threw", error);
    return [];
  }
}

export async function getServicePackage(
  id: string,
): Promise<ServicePackage | null> {
  const all = await getServicePackages({ includeUpsells: true });
  return all.find((p) => p.id === id) ?? null;
}

export { formatPrice } from "./client";
