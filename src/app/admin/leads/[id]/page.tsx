import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CareerLeadPanel } from "@/components/admin/CareerLeadPanel";
import { LeadDetailView } from "@/components/admin/LeadDetailView";
import { getCareerLeadDetail } from "@/lib/admin/careerDetail";
import { getLeadDetail } from "@/lib/admin/detail";
import { isAdmin } from "@/lib/admin/guard";
import { getAppUrl } from "@/lib/appUrl";
import { buildArtifacts } from "@/lib/career/artifacts";
import { getServicePackages } from "@/lib/packages";

import {
  approvePreviewAction,
  archivePreviewAction,
  deletePreviewAction,
  markPreviewSentAction,
  regeneratePreviewAction,
  removeProfileImageAction,
  setPreviewRevokedAction,
  setProfileImageAction,
} from "../../career-actions";
import {
  addDeliverableAction,
  analyzeForLeadAction,
  cancelFollowUpAction,
  createOrderAction,
  markOrderPaidAction,
  saveOverridesAction,
  sendManualEmailAction,
  sendReportAction,
  setDoNotContactAction,
  setFulfillmentAction,
  setLeadStatusAction,
  setReportRevokedAction,
  updateLeadAction,
} from "../../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lead",
  robots: { index: false, follow: false },
};

/**
 * One lead, end to end.
 *
 * The actions are bound to this lead's id here, on the server, so a client
 * component can never pass an id of its own choosing. Each action still
 * re-checks the admin session — binding is convenience, not authorisation.
 */
export default async function LeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin");

  const { id } = await params;
  const [lead, packages, career] = await Promise.all([
    getLeadDetail(id),
    getServicePackages({ includeUpsells: true }),
    getCareerLeadDetail(id),
  ]);

  if (!lead) notFound();

  const analysisId = lead.analysis?.id ?? null;
  const previewId = career?.preview.id ?? null;

  /*
   * The artifacts are built here rather than inside the panel.
   *
   * The panel is a client component, so anything handed to it is serialised
   * into the admin's browser — and the profile carries the evidence corpus,
   * which is the prospect's raw source text. Deriving on the server means the
   * operator sees exactly what the prospect sees without that ever crossing
   * the boundary.
   */
  const artifacts =
    career?.preview.profile && career.preview.intelligence
      ? buildArtifacts(career.preview.profile, career.preview.intelligence)
      : null;

  return (
    <>
      {/* Only rendered for leads that came through the career funnel; a lead
          created from a CV upload has no preview and sees the existing view
          exactly as before. */}
      {career && previewId && (
        <div className="container-page pt-6">
          <CareerLeadPanel
            leadId={id}
            detail={career}
            artifacts={artifacts}
            actions={{
              regenerate: regeneratePreviewAction.bind(null, id),
              markSent: markPreviewSentAction.bind(null, id, previewId),
              approve: approvePreviewAction.bind(null, id, previewId),
              setRevoked: setPreviewRevokedAction.bind(null, id, previewId),
              archive: archivePreviewAction.bind(null, id, previewId),
              deletePreview: deletePreviewAction.bind(null, id, previewId),
              setProfileImage: setProfileImageAction.bind(null, id, previewId),
              removeProfileImage: removeProfileImageAction.bind(
                null,
                id,
                previewId,
              ),
            }}
          />
        </div>
      )}

      <LeadDetailView
      lead={lead}
      packages={packages}
      reportBaseUrl={getAppUrl()}
      actions={{
        analyze: analyzeForLeadAction.bind(null, id),
        sendReport: sendReportAction.bind(null, id),
        setStatus: setLeadStatusAction.bind(null, id),
        setDoNotContact: setDoNotContactAction.bind(null, id),
        updateLead: updateLeadAction.bind(null, id),
        saveOverrides: analysisId
          ? saveOverridesAction.bind(null, id, analysisId)
          : async () => ({ ok: false, message: "No analysis to edit." }),
        setRevoked: analysisId
          ? setReportRevokedAction.bind(null, id, analysisId)
          : async () => ({ ok: false, message: "No report yet." }),
        sendManualEmail: sendManualEmailAction.bind(null, id),
        cancelFollowUp: cancelFollowUpAction.bind(null, id),
        createOrder: createOrderAction.bind(null, id),
        markOrderPaid: markOrderPaidAction.bind(null, id),
        setFulfillment: setFulfillmentAction.bind(null, id),
        addDeliverable: addDeliverableAction.bind(null, id),
      }}
      />
    </>
  );
}
