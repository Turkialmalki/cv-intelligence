"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  Eye,
  Mail,
  Upload,
} from "lucide-react";

import { scoreColor } from "@/components/report/ScoreGauge";
import type { ActionResult } from "@/app/admin/actions";
import type { LeadDetail } from "@/lib/admin/detail";
import { LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/crm/status";
import { FOLLOW_UP_LABELS } from "@/lib/followups/engine";
import { LIFECYCLE_TEMPLATES } from "@/lib/email/lifecycle";
import type { ServicePackage } from "@/lib/packages/client";
import { formatPrice } from "@/lib/packages/client";

import {
  ActionButton,
  ActionMessage,
  Field,
  Panel,
  StatusBadge,
  TemperatureBadge,
  TextArea,
} from "./primitives";

/**
 * The single-lead working surface.
 *
 * Ordered by what the admin does in sequence: read the situation, upload the
 * CV, send the report, watch engagement, take the money, deliver, upsell.
 * The candidate-facing report is linked rather than embedded — the only
 * honest preview of what a candidate sees is the page they actually get.
 */

export interface LeadDetailActions {
  analyze: (formData: FormData) => Promise<ActionResult>;
  sendReport: () => Promise<ActionResult>;
  setStatus: (status: string) => Promise<ActionResult>;
  setDoNotContact: (value: boolean) => Promise<ActionResult>;
  updateLead: (formData: FormData) => Promise<ActionResult>;
  saveOverrides: (formData: FormData) => Promise<ActionResult>;
  setRevoked: (revoked: boolean) => Promise<ActionResult>;
  sendManualEmail: (template: string) => Promise<ActionResult>;
  cancelFollowUp: (followUpId: string) => Promise<ActionResult>;
  createOrder: (packageId: string) => Promise<ActionResult>;
  markOrderPaid: (orderId: string) => Promise<ActionResult>;
  setFulfillment: (orderId: string, status: string) => Promise<ActionResult>;
  addDeliverable: (orderId: string, formData: FormData) => Promise<ActionResult>;
}

const FULFILLMENT_STEPS = [
  "not_started",
  "in_progress",
  "ready",
  "delivered",
] as const;

function when(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function LeadDetailView({
  lead,
  packages,
  reportBaseUrl,
  actions,
}: {
  lead: LeadDetail;
  packages: ServicePackage[];
  reportBaseUrl: string;
  actions: LeadDetailActions;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();

  const run = async (
    operation: () => Promise<ActionResult>,
  ): Promise<ActionResult> => {
    const result = await operation();
    if (result.ok) refresh();
    return result;
  };

  const paidOrder = lead.orders.find((order) => order.status === "paid");

  return (
    <div className="min-h-dvh bg-ink-50/40">
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/admin"
              className="btn-ghost !min-h-[36px] !px-2.5 !text-[13px]"
            >
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              Pipeline
            </Link>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold text-ink-900">
                {lead.name}
              </div>
              <div className="truncate text-[12px] text-ink-500">
                {lead.email}
              </div>
            </div>
          </div>
          {lead.analysis && !lead.analysis.revoked && (
            <a
              href={`${reportBaseUrl}/r/${lead.analysis.token}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary !min-h-[38px] !px-3.5 !text-[13px]"
            >
              Open report
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </header>

      <main className="container-page grid gap-5 py-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <Summary lead={lead} />

          <Panel title={lead.analysis ? "Re-analyse CV" : "Upload CV"}>
            <AnalyzeForm
              defaultTargetRole={lead.targetRole ?? ""}
              onAnalyze={actions.analyze}
              onDone={refresh}
            />
          </Panel>

          {lead.analysis && (
            <>
              <Panel title="Report">
                <ReportPanel
                  lead={lead}
                  reportBaseUrl={reportBaseUrl}
                  actions={actions}
                  run={run}
                />
              </Panel>

              <Panel title="Customer-facing edits">
                <OverridesForm
                  lead={lead}
                  packages={packages}
                  onSave={actions.saveOverrides}
                  onDone={refresh}
                />
              </Panel>
            </>
          )}

          <Panel title="Orders and delivery">
            <OrdersPanel
              lead={lead}
              packages={packages}
              actions={actions}
              run={run}
            />
          </Panel>

          <Panel title="Activity">
            <ActivityTimeline lead={lead} />
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Pipeline">
            <StatusPanel lead={lead} actions={actions} run={run} />
          </Panel>

          <Panel title="Follow-ups">
            <FollowUpsPanel lead={lead} actions={actions} run={run} />
          </Panel>

          <Panel title="Send a message">
            <ManualEmailPanel lead={lead} actions={actions} run={run} />
          </Panel>

          <Panel title="Lead details">
            <LeadForm lead={lead} onSave={actions.updateLead} onDone={refresh} />
          </Panel>

          {paidOrder && (
            <p className="text-[12px] leading-relaxed text-ink-400">
              This lead has a settled order. Automatic sales nudges have
              stopped; only delivery and upsell messages remain.
            </p>
          )}
        </aside>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function Summary({ lead }: { lead: LeadDetail }) {
  const analysis = lead.analysis;

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={lead.status} />
        <TemperatureBadge
          temperature={lead.temperature}
          score={lead.temperatureScore}
        />
        {lead.doNotContact && (
          <span className="inline-flex items-center rounded-lg border border-signal-critical/30 bg-signal-critical/5 px-2 py-1 text-[12px] font-semibold text-signal-critical">
            Do not contact
          </span>
        )}
        <span className="text-[12px] text-ink-400">
          via {lead.source}
        </span>
      </div>

      <dl className="mt-5 grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="eyebrow">Target</dt>
          <dd className="mt-1 text-[14px] font-semibold text-ink-900">
            {lead.targetRole ?? "Not set"}
          </dd>
          {lead.targetCompany && (
            <dd className="text-[12px] text-ink-400">{lead.targetCompany}</dd>
          )}
        </div>

        <div>
          <dt className="eyebrow">Score</dt>
          <dd className="mt-1">
            {analysis ? (
              <span
                className="num text-[22px] font-bold"
                style={{ color: scoreColor(analysis.overallScore) }}
              >
                {analysis.overallScore}
                <span className="text-[14px] font-medium text-ink-400">
                  {" "}
                  → {analysis.potentialScore}
                </span>
              </span>
            ) : (
              <span className="text-[14px] text-ink-400">No CV yet</span>
            )}
          </dd>
        </div>

        <div>
          <dt className="eyebrow">Engagement</dt>
          <dd className="mt-1 flex items-center gap-1.5 text-[14px] font-semibold text-ink-900">
            <Eye className="h-4 w-4 text-ink-400" aria-hidden="true" />
            {analysis ? `${analysis.viewCount} views` : "—"}
          </dd>
          {analysis?.lastViewedAt && (
            <dd className="text-[12px] text-ink-400">
              last {when(analysis.lastViewedAt)}
            </dd>
          )}
        </div>
      </dl>

      {lead.temperatureReasons.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-1.5">
          {lead.temperatureReasons.map((reason) => (
            <li
              key={reason.key}
              className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-500"
            >
              {reason.label}
              {reason.points > 0 && (
                <span className="num ms-1 font-semibold text-ink-700">
                  +{reason.points}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {lead.adminNotes && (
        <p className="mt-4 whitespace-pre-wrap rounded-xl bg-ink-50 p-3.5 text-[13px] leading-relaxed text-ink-600">
          {lead.adminNotes}
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function AnalyzeForm({
  defaultTargetRole,
  onAnalyze,
  onDone,
}: {
  defaultTargetRole: string;
  onAnalyze: (formData: FormData) => Promise<ActionResult>;
  onDone: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);

    const formData = new FormData(event.currentTarget);
    try {
      const result = await onAnalyze(formData);
      setState(result);
      if (result.ok) onDone();
    } catch {
      setState({ ok: false, message: "The analysis failed." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="text-[13px] font-semibold text-ink-700">CV file</span>
        <input
          type="file"
          name="file"
          accept=".pdf,.docx,.doc,.txt"
          className="mt-1.5 block w-full text-[13px] text-ink-600 file:me-3 file:rounded-lg file:border-0 file:bg-ink-900 file:px-3.5 file:py-2 file:text-[13px] file:font-semibold file:text-white hover:file:bg-ink-800"
        />
        <span className="mt-1 block text-[12px] text-ink-400">
          PDF, DOCX or TXT. A scanned or image-only PDF has no readable text
          and will be rejected rather than scored.
        </span>
      </label>

      <TextArea
        label="Or paste the CV text"
        name="pastedText"
        rows={4}
        placeholder="Useful when the candidate sent the CV as message text."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Target role"
          name="targetRole"
          defaultValue={defaultTargetRole}
          placeholder="Senior Project Manager"
        />
      </div>

      <TextArea
        label="Job description"
        name="jobDescription"
        rows={4}
        placeholder="Optional. With one, the gap analysis is specific to the posting rather than general."
      />

      <button type="submit" disabled={pending} className="btn-primary">
        <Upload className="h-4 w-4" aria-hidden="true" />
        {pending ? "Analysing…" : "Analyse CV"}
      </button>

      <ActionMessage state={state} />
    </form>
  );
}

/* -------------------------------------------------------------------------- */

function ReportPanel({
  lead,
  reportBaseUrl,
  actions,
  run,
}: {
  lead: LeadDetail;
  reportBaseUrl: string;
  actions: LeadDetailActions;
  run: (operation: () => Promise<ActionResult>) => Promise<ActionResult>;
}) {
  const analysis = lead.analysis;
  if (!analysis) return null;

  const url = `${reportBaseUrl}/r/${analysis.token}`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-ink-50 p-3.5">
        <div className="eyebrow">Private link</div>
        <code className="mt-1 block break-all text-[12px] text-ink-600">
          {url}
        </code>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-[13px]">
        <div>
          <dt className="text-ink-400">Sent</dt>
          <dd className="font-medium text-ink-900">{when(analysis.sentAt)}</dd>
        </div>
        <div>
          <dt className="text-ink-400">First opened</dt>
          <dd className="font-medium text-ink-900">
            {when(analysis.firstViewedAt)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-start gap-2">
        <ActionButton
          label={analysis.sentAt ? "Send again" : "Send report"}
          pendingLabel="Sending…"
          variant="primary"
          onRun={() => run(actions.sendReport)}
          confirm={
            analysis.sentAt
              ? "This lead has already been sent the report. Send it again?"
              : undefined
          }
        />
        <ActionButton
          label={analysis.revoked ? "Restore link" : "Revoke link"}
          onRun={() => run(() => actions.setRevoked(!analysis.revoked))}
          confirm={
            analysis.revoked
              ? undefined
              : "The candidate will no longer be able to open this report. Continue?"
          }
        />
      </div>

      {analysis.revoked && (
        <p className="rounded-xl border border-signal-medium/30 bg-signal-medium/5 px-3.5 py-2.5 text-[13px] text-ink-700">
          This link is revoked. Anyone opening it sees an explanation, not the
          report.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function OverridesForm({
  lead,
  packages,
  onSave,
  onDone,
}: {
  lead: LeadDetail;
  packages: ServicePackage[];
  onSave: (formData: FormData) => Promise<ActionResult>;
  onDone: () => void;
}) {
  const analysis = lead.analysis;
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionResult | null>(null);

  if (!analysis) return null;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);
    try {
      const result = await onSave(new FormData(event.currentTarget));
      setState(result);
      if (result.ok) onDone();
    } catch {
      setState({ ok: false, message: "Could not save." });
    } finally {
      setPending(false);
    }
  };

  const issues = analysis.result.findings.filter(
    (finding) => finding.severity !== "positive",
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-[12px] leading-relaxed text-ink-400">
        Edits are stored separately and applied when the report renders. The
        engine&rsquo;s own output is never overwritten, so any edit here can be
        undone by clearing the field.
      </p>

      <TextArea
        label="Replace the recommendation"
        name="recommendation"
        rows={4}
        defaultValue={analysis.overrides.recommendation ?? ""}
        placeholder="Leave empty to use the generated recommendation."
      />

      <label className="block">
        <span className="text-[13px] font-semibold text-ink-700">
          Recommend a different package
        </span>
        <select
          name="recommendedPackageId"
          defaultValue={analysis.overrides.recommendedPackageId ?? ""}
          className="field mt-1.5 !py-2.5 !text-[14px]"
        >
          <option value="">Use the generated recommendation</option>
          {packages.map((servicePackage) => (
            <option key={servicePackage.id} value={servicePackage.id}>
              {servicePackage.name}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Adjust the score"
          name="overallScore"
          type="number"
          defaultValue={
            analysis.overrides.overallScore !== undefined
              ? String(analysis.overrides.overallScore)
              : ""
          }
          hint="Only with a reason. Leave empty to keep the engine's score."
        />
        <Field
          label="Reason for the adjustment"
          name="scoreNote"
          defaultValue={analysis.overrides.scoreNote ?? ""}
        />
      </div>

      <fieldset>
        <legend className="text-[13px] font-semibold text-ink-700">
          Hide findings that do not apply
        </legend>
        <div className="mt-2 max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-ink-200 p-3">
          {issues.map((finding) => (
            <label key={finding.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                name="hiddenFindingIds"
                value={finding.id}
                defaultChecked={analysis.overrides.hiddenFindingIds?.includes(
                  finding.id,
                )}
                className="mt-0.5"
              />
              <span className="text-[13px] leading-snug text-ink-600">
                {finding.title}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <TextArea
        label="Internal note"
        name="internalNote"
        rows={2}
        defaultValue={analysis.overrides.internalNote ?? ""}
        hint="Never rendered to the candidate."
      />

      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Saving…" : "Save edits"}
      </button>

      <ActionMessage state={state} />
    </form>
  );
}

/* -------------------------------------------------------------------------- */

function StatusPanel({
  lead,
  actions,
  run,
}: {
  lead: LeadDetail;
  actions: LeadDetailActions;
  run: (operation: () => Promise<ActionResult>) => Promise<ActionResult>;
}) {
  const [state, setState] = useState<ActionResult | null>(null);

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-[13px] font-semibold text-ink-700">Stage</span>
        <select
          value={lead.status}
          onChange={async (event) => {
            setState(await run(() => actions.setStatus(event.target.value)));
          }}
          className="field mt-1.5 !py-2.5 !text-[14px]"
        >
          {LEAD_STATUSES.map((status) => (
            <option key={status} value={status}>
              {LEAD_STATUS_LABELS[status].en}
            </option>
          ))}
        </select>
      </label>

      <ActionButton
        label={
          lead.doNotContact ? "Allow contact again" : "Mark do-not-contact"
        }
        onRun={() => run(() => actions.setDoNotContact(!lead.doNotContact))}
        confirm={
          lead.doNotContact
            ? undefined
            : "This cancels every queued follow-up for this lead. Continue?"
        }
      />

      <div className="text-[12px] text-ink-400">
        Last contacted {when(lead.lastContactedAt)}
      </div>

      <ActionMessage state={state} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function FollowUpsPanel({
  lead,
  actions,
  run,
}: {
  lead: LeadDetail;
  actions: LeadDetailActions;
  run: (operation: () => Promise<ActionResult>) => Promise<ActionResult>;
}) {
  const pending = lead.followUps.filter(
    (followUp) => followUp.status === "pending",
  );
  const history = lead.followUps.filter(
    (followUp) => followUp.status !== "pending",
  );

  return (
    <div className="space-y-4">
      {pending.length === 0 ? (
        <p className="text-[13px] text-ink-400">
          Nothing queued. The sequence starts when the report is sent.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {pending.map((followUp) => (
            <li key={followUp.id} className="rounded-xl border border-ink-200 p-3">
              <div className="text-[13px] font-semibold text-ink-900">
                {FOLLOW_UP_LABELS[followUp.kind].en}
              </div>
              <div className="text-[12px] text-ink-400">
                due {when(followUp.dueAt)}
              </div>
              <div className="mt-2">
                <ActionButton
                  label="Cancel"
                  variant="ghost"
                  onRun={() => run(() => actions.cancelFollowUp(followUp.id))}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {history.length > 0 && (
        <ul className="space-y-1.5 border-t border-ink-200 pt-3">
          {history.map((followUp) => (
            <li key={followUp.id} className="text-[12px] text-ink-400">
              {FOLLOW_UP_LABELS[followUp.kind].en} — {followUp.status}
              {followUp.sentAt && ` ${when(followUp.sentAt)}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function ManualEmailPanel({
  lead,
  actions,
  run,
}: {
  lead: LeadDetail;
  actions: LeadDetailActions;
  run: (operation: () => Promise<ActionResult>) => Promise<ActionResult>;
}) {
  const [template, setTemplate] = useState<string>(LIFECYCLE_TEMPLATES[0]);

  if (lead.doNotContact) {
    return (
      <p className="text-[13px] text-ink-500">
        This lead has asked not to be contacted.
      </p>
    );
  }

  if (!lead.analysis) {
    return (
      <p className="text-[13px] text-ink-400">
        Analyse a CV first — every message links back to the report.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <select
        value={template}
        onChange={(event) => setTemplate(event.target.value)}
        className="field !py-2.5 !text-[14px]"
        aria-label="Message"
      >
        {LIFECYCLE_TEMPLATES.map((value) => (
          <option key={value} value={value}>
            {value.replace(/_/g, " ")}
          </option>
        ))}
      </select>

      <ActionButton
        label="Send now"
        pendingLabel="Sending…"
        onRun={() => run(() => actions.sendManualEmail(template))}
      />

      <p className="text-[12px] leading-relaxed text-ink-400">
        <Mail className="me-1 inline h-3 w-3" aria-hidden="true" />
        Sent in {lead.localePref === "ar" ? "Arabic" : "English"}, to{" "}
        {lead.email}.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function OrdersPanel({
  lead,
  packages,
  actions,
  run,
}: {
  lead: LeadDetail;
  packages: ServicePackage[];
  actions: LeadDetailActions;
  run: (operation: () => Promise<ActionResult>) => Promise<ActionResult>;
}) {
  const [packageId, setPackageId] = useState(packages[0]?.id ?? "");

  return (
    <div className="space-y-5">
      {lead.orders.length === 0 && (
        <p className="text-[13px] text-ink-400">
          No orders yet. One is created automatically when the candidate starts
          a checkout from their report.
        </p>
      )}

      {lead.orders.map((order) => (
        <div key={order.id} className="rounded-xl border border-ink-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[14px] font-semibold capitalize text-ink-900">
                {order.packageId.replace(/_/g, " ")}
              </div>
              <div className="text-[12px] text-ink-400">
                {order.amount > 0
                  ? formatPrice(order.amount, order.currency, "en")
                  : "No price set"}{" "}
                · {order.reference}
              </div>
            </div>
            <span
              className={`rounded-lg border px-2 py-1 text-[12px] font-semibold ${
                order.status === "paid"
                  ? "border-signal-positive/30 bg-signal-positive/10 text-signal-positive"
                  : "border-ink-200 bg-ink-50 text-ink-500"
              }`}
            >
              {order.status}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {FULFILLMENT_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => void run(() => actions.setFulfillment(order.id, step))}
                className={`rounded-lg border px-2.5 py-1.5 text-[12px] font-medium capitalize transition-colors ${
                  order.fulfillmentStatus === step
                    ? "border-ink-900 bg-ink-900 text-white"
                    : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"
                }`}
              >
                {step.replace(/_/g, " ")}
              </button>
            ))}
          </div>

          {order.status === "pending" && (
            <div className="mt-3">
              <ActionButton
                label="Mark paid"
                onRun={() => run(() => actions.markOrderPaid(order.id))}
                confirm="Record this order as paid? Use only when payment has actually been confirmed."
              />
            </div>
          )}

          {order.deliverables.length > 0 && (
            <ul className="mt-3 space-y-1">
              {order.deliverables.map((deliverable) => (
                <li key={deliverable.id} className="text-[13px]">
                  <a
                    href={deliverable.externalUrl ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-700 hover:underline"
                  >
                    {deliverable.label}
                  </a>
                </li>
              ))}
            </ul>
          )}

          <DeliverableForm
            onAdd={(formData) =>
              run(() => actions.addDeliverable(order.id, formData))
            }
          />
        </div>
      ))}

      {packages.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 border-t border-ink-200 pt-4">
          <label className="min-w-[200px] flex-1">
            <span className="text-[13px] font-semibold text-ink-700">
              Create an order manually
            </span>
            <select
              value={packageId}
              onChange={(event) => setPackageId(event.target.value)}
              className="field mt-1.5 !py-2.5 !text-[14px]"
            >
              {packages.map((servicePackage) => (
                <option key={servicePackage.id} value={servicePackage.id}>
                  {servicePackage.name}
                </option>
              ))}
            </select>
          </label>
          <ActionButton
            label="Create order"
            onRun={() => run(() => actions.createOrder(packageId))}
          />
        </div>
      )}
    </div>
  );
}

function DeliverableForm({
  onAdd,
}: {
  onAdd: (formData: FormData) => Promise<ActionResult>;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);
    const form = event.currentTarget;
    try {
      const result = await onAdd(new FormData(form));
      setState(result);
      if (result.ok) form.reset();
    } catch {
      setState({ ok: false, message: "Could not add that." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2">
      <label className="min-w-[140px] flex-1">
        <span className="text-[12px] font-medium text-ink-500">File name</span>
        <input
          name="label"
          placeholder="Final CV (PDF)"
          className="field mt-1 !py-2 !text-[13px]"
        />
      </label>
      <label className="min-w-[180px] flex-[2]">
        <span className="text-[12px] font-medium text-ink-500">Link</span>
        <input
          name="externalUrl"
          type="url"
          placeholder="https://…"
          className="field mt-1 !py-2 !text-[13px]"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="btn-secondary !min-h-[38px] !px-3.5 !text-[13px]"
      >
        {pending ? "Adding…" : "Add"}
      </button>
      <div className="w-full">
        <ActionMessage state={state} />
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */

function ActivityTimeline({ lead }: { lead: LeadDetail }) {
  const entries = [
    ...lead.events.map((event) => ({
      at: event.createdAt,
      label: event.type.replace(/_/g, " "),
      detail:
        typeof event.metadata.packageId === "string"
          ? event.metadata.packageId.replace(/_/g, " ")
          : typeof event.metadata.section === "string"
            ? event.metadata.section
            : null,
      kind: "event" as const,
    })),
    ...lead.emails.map((email) => ({
      at: email.createdAt,
      label: `email · ${email.eventType.replace(/_/g, " ")}`,
      detail: email.status === "sent" ? email.recipient : email.status,
      kind: "email" as const,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  if (entries.length === 0) {
    return <p className="text-[13px] text-ink-400">Nothing recorded yet.</p>;
  }

  return (
    <ol className="space-y-2">
      {entries.slice(0, 60).map((entry, index) => (
        <li
          key={`${entry.at}-${index}`}
          className="flex items-baseline justify-between gap-3 border-b border-ink-200/60 pb-2 last:border-0"
        >
          <span className="text-[13px] capitalize text-ink-700">
            {entry.label}
            {entry.detail && (
              <span className="ms-1.5 text-ink-400">{entry.detail}</span>
            )}
          </span>
          <span className="shrink-0 text-[12px] text-ink-400">
            {when(entry.at)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------------------- */

function LeadForm({
  lead,
  onSave,
  onDone,
}: {
  lead: LeadDetail;
  onSave: (formData: FormData) => Promise<ActionResult>;
  onDone: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);
    try {
      const result = await onSave(new FormData(event.currentTarget));
      setState(result);
      if (result.ok) onDone();
    } catch {
      setState({ ok: false, message: "Could not save." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Name" name="name" defaultValue={lead.name} required />
      <Field
        label="Email"
        name="email"
        type="email"
        defaultValue={lead.email}
        required
      />
      <Field
        label="LinkedIn"
        name="linkedinUrl"
        type="url"
        defaultValue={lead.linkedinUrl ?? ""}
      />
      <Field
        label="Target role"
        name="targetRole"
        defaultValue={lead.targetRole ?? ""}
      />
      <Field
        label="Target company"
        name="targetCompany"
        defaultValue={lead.targetCompany ?? ""}
      />
      <label className="block">
        <span className="text-[13px] font-semibold text-ink-700">
          Report language
        </span>
        <select
          name="localePref"
          defaultValue={lead.localePref}
          className="field mt-1.5 !py-2.5 !text-[14px]"
        >
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
      </label>
      <TextArea
        label="Internal notes"
        name="adminNotes"
        rows={3}
        defaultValue={lead.adminNotes ?? ""}
      />
      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Saving…" : "Save"}
      </button>
      <ActionMessage state={state} />
    </form>
  );
}
