import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReportExperience } from "@/components/report/ReportExperience";
import { ReportUnavailable } from "@/components/report/ReportUnavailable";
import { getServicePackages } from "@/lib/packages";
import { buildDocumentPreview } from "@/lib/report/documentPreview";
import {
  applyNarrativeOverrides,
} from "@/lib/report/overrides";
import { buildNarrative } from "@/lib/report/narrative";
import { getExtractedText, getReportByToken } from "@/lib/repository";
import { isValidTokenFormat } from "@/lib/tokens";

/**
 * The report page.
 *
 * Rendered on the server from the database by token, which is what makes a
 * report survive a refresh, a new device or a shared link. The narrative is
 * derived here rather than in the browser so the page is complete on first
 * paint — a candidate opening this from a LinkedIn message on a phone should
 * see their score, not a spinner.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your CV Report",
  // Reports are private URLs and must never be indexed.
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  // Reject malformed tokens before touching the database.
  if (!isValidTokenFormat(token)) notFound();

  const report = await getReportByToken(token);
  if (!report) notFound();

  // A revoked or expired link is a different situation from a wrong one: the
  // person holding it was genuinely sent it, so they get an explanation and a
  // way forward rather than a 404.
  if (report.revoked || report.expired) {
    return <ReportUnavailable />;
  }

  const narrative = applyNarrativeOverrides(
    buildNarrative(report.result, report.targetRole),
    report.overrides,
  );

  const [packages, extractedText] = await Promise.all([
    getServicePackages(),
    getExtractedText(report.analysisId),
  ]);

  // Built on the server so the raw CV text never reaches the browser — only
  // the structured, truncated preview derived from it does.
  // The rewrite list comes from the engine, so the document view and the
  // line-level before/after cards can never disagree about what is wrong.
  const documentPreview = extractedText
    ? buildDocumentPreview(extractedText, report.result.comparison)
    : null;

  return (
    <ReportExperience
      result={report.result}
      narrative={narrative}
      packages={packages}
      documentPreview={documentPreview}
      token={report.token}
      candidateName={report.candidateName}
      targetRole={report.targetRole}
      createdAt={report.createdAt}
      preferredLocale={report.localePref}
    />
  );
}
