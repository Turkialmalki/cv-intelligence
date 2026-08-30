import { PACKAGE_IDS, type PackageId } from "../packages/ids";

/**
 * Who is allowed to take the document away.
 *
 * The showroom's free/paid boundary is not *seeing* the rebuilt CV — the whole
 * page is built around the person reading their own improved CV in full,
 * because that is what makes them want it. The boundary is **extraction**:
 * copy, download, print, export.
 *
 * That makes this module small and load-bearing. It is the single place that
 * answers "may this lead take the file", and it is a pure function of settled
 * orders so it can be unit tested and cannot accidentally consult the URL, the
 * session, or anything the caller controls.
 *
 * ## What is deliberately not an input
 *
 * The preview token and the friendly slug. Both are bearer credentials that
 * admit their holder to *their preview* — that is all they have ever meant.
 * Neither is authorisation for paid content, and a change that made one so
 * would turn a forwarded link into a free CV export.
 *
 * ## Where this is enforced
 *
 * At the export endpoint, server-side, before a single byte of the document is
 * serialised. The UI also hides the affordance, but that is courtesy: a signed
 * -out request straight to the endpoint has to fail on its own, and there is a
 * test that fires exactly that request.
 */

/**
 * Packages that include the finished CV as a file.
 *
 * `cv_unlock` is the entry product and buys precisely this. The larger tiers
 * contain it, so they grant it too — somebody who bought the full
 * transformation should never be told to buy the CV separately.
 *
 * `intelligence_review` is deliberately absent: it is an analysis of the
 * person's positioning, not a rebuilt document, and does not include the file.
 */
const EXPORT_GRANTING: ReadonlySet<string> = new Set<PackageId>([
  "cv_unlock",
  "full_transformation",
  "career_presence",
]);

/** Guards the set above against a package id being renamed out from under it. */
export function exportGrantingPackageIds(): PackageId[] {
  return PACKAGE_IDS.filter((id) => EXPORT_GRANTING.has(id));
}

/**
 * Whether these settled orders entitle the lead to the export.
 *
 * Takes the package ids of orders that are already **paid**. A pending order is
 * not a purchase; treating one as a purchase would let anybody who clicked
 * checkout and abandoned it download the document.
 */
export function grantsCvExport(paidPackageIds: readonly string[]): boolean {
  return paidPackageIds.some((id) => EXPORT_GRANTING.has(id));
}

/** The formats the export endpoint will produce. */
export const EXPORT_FORMATS = ["txt", "md"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(value: string): value is ExportFormat {
  return (EXPORT_FORMATS as readonly string[]).includes(value);
}
