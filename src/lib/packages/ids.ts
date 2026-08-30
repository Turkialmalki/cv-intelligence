/**
 * Package identifiers, isolated from the server-only package repository so
 * client components and pure logic can reference a tier by name without
 * pulling the service-role Supabase client into the browser bundle.
 */

export const PACKAGE_IDS = [
  /**
   * The showroom's entry product: the full rebuild of the CV the prospect can
   * already see page one of. Priced in the database like every other package.
   */
  "cv_unlock",
  "intelligence_review",
  "full_transformation",
  "career_presence",
] as const;

export type PackageId = (typeof PACKAGE_IDS)[number];

export function isPackageId(value: string): value is PackageId {
  return (PACKAGE_IDS as readonly string[]).includes(value);
}
