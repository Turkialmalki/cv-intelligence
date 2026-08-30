"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Minus,
} from "lucide-react";

import type { CareerActionResult } from "@/app/admin/career-actions";
import type {
  CareerLeadRow,
  CareerPipelineData,
} from "@/lib/admin/careerPipeline";
import { FUNNEL_LABELS, type FunnelStage } from "@/lib/career/conversion";
import { formatPrice } from "@/lib/packages/client";

/**
 * The revenue command centre.
 *
 * Two jobs, in this order. The box at the top is the operator's whole normal
 * workflow — paste, generate, copy, send — and it is deliberately the first
 * thing on the page, at full width, above the metrics. The metrics matter
 * weekly; the box matters every time this page is opened.
 *
 * The table below is triage: sorted by conversion score so the person most
 * likely to buy is the first row, because that is the only question the
 * operator is really asking when they scan it.
 */

export function CareerCommandCenter({
  data,
  onGenerate,
}: {
  data: CareerPipelineData;
  onGenerate: (formData: FormData) => Promise<CareerActionResult>;
}) {
  return (
    <div className="min-h-dvh bg-ink-50/40">
      <header className="border-b border-ink-200 bg-white">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="btn-ghost !min-h-[36px] !px-2.5 !text-[13px]"
            >
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              Pipeline
            </Link>
            <div className="text-[15px] font-bold text-ink-900">Leads</div>
          </div>

          {data.needsReview > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-signal-medium/40 bg-signal-medium/10 px-2.5 py-1.5 text-[12px] font-semibold text-signal-medium">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              {data.needsReview} need review
            </span>
          )}
        </div>
      </header>

      <main className="container-page space-y-8 py-8">
        <GenerateBox onGenerate={onGenerate} />

        {!data.available ? (
          <div className="card p-6 text-[14px] text-ink-500">
            The database isn&apos;t reachable, so no leads can be shown. Check the
            Supabase environment variables.
          </div>
        ) : (
          <>
            <FunnelStats data={data} />
            <LeadTable leads={data.leads} />
          </>
        )}
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The one input                                                              */
/* -------------------------------------------------------------------------- */

function GenerateBox({
  onGenerate,
}: {
  onGenerate: (formData: FormData) => Promise<CareerActionResult>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CareerActionResult | null>(null);
  const [showOptional, setShowOptional] = useState(false);
  const [copied, setCopied] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    setPending(true);
    setResult(null);
    setCopied(false);

    const formData = new FormData(event.currentTarget);
    try {
      const outcome = await onGenerate(formData);
      setResult(outcome);
      // A failed acquisition needs the paste box, so reveal it rather than
      // making the operator hunt for the disclosure they skipped.
      if (!outcome.ok && outcome.needs?.kind === "paste_profile") {
        setShowOptional(true);
      }
      if (outcome.ok) router.refresh();
    } catch {
      setResult({ ok: false, message: "Something went wrong." });
    } finally {
      setPending(false);
    }
  };

  const copyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused; the operator can still select it.
    }
  };

  return (
    <section className="card p-5 sm:p-7">
      <form onSubmit={submit}>
        <label
          htmlFor="linkedinUrl"
          className="eyebrow block text-ink-400"
        >
          Paste LinkedIn profile
        </label>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            id="linkedinUrl"
            name="linkedinUrl"
            type="text"
            required
            autoComplete="off"
            placeholder="linkedin.com/in/example"
            className="field flex-1 !text-[16px]"
          />
          <button
            type="submit"
            disabled={pending}
            className="btn-primary sm:min-w-[160px]"
          >
            {pending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Generating…
              </>
            ) : (
              "Generate"
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowOptional((open) => !open)}
          className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 transition hover:text-ink-900"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform ${showOptional ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
          Profile text and details
        </button>

        <div className={showOptional ? "mt-4 space-y-4" : "hidden"}>
          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">
              Profile text
            </span>
            <textarea
              name="profileText"
              rows={6}
              placeholder="Open the profile, select all, copy, paste here."
              className="field mt-1.5 !py-2.5 !text-[13px]"
            />
            <span className="mt-1 block text-[12px] leading-relaxed text-ink-400">
              LinkedIn&apos;s own APIs never return someone else&apos;s profile,
              so this is what makes the preview specific rather than generic.
              Interface text is stripped automatically — paste the whole page.
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-[13px] font-semibold text-ink-700">
                Target role
              </span>
              <input
                name="targetRole"
                type="text"
                placeholder="Optional"
                className="field mt-1.5 !py-2.5 !text-[14px]"
              />
            </label>
            <label className="block">
              <span className="text-[13px] font-semibold text-ink-700">
                Email
              </span>
              <input
                name="email"
                type="email"
                placeholder="Optional"
                className="field mt-1.5 !py-2.5 !text-[14px]"
              />
            </label>
            <label className="block">
              <span className="text-[13px] font-semibold text-ink-700">
                Preview language
              </span>
              <select
                name="locale"
                defaultValue="en"
                className="field mt-1.5 !py-2.5 !text-[14px]"
              >
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">
              Internal notes
            </span>
            <textarea
              name="notes"
              rows={2}
              placeholder="Never shown to them."
              className="field mt-1.5 !py-2.5 !text-[14px]"
            />
          </label>
        </div>
      </form>

      {result && (
        <GenerateResult
          result={result}
          copied={copied}
          onCopy={copyMessage}
        />
      )}
    </section>
  );
}

/**
 * The checklist §23 asks for, plus the two buttons that are the operator's
 * only normal actions afterwards.
 */
function GenerateResult({
  result,
  copied,
  onCopy,
}: {
  result: CareerActionResult;
  copied: boolean;
  onCopy: (text: string) => Promise<void>;
}) {
  return (
    <div className="mt-6 border-t border-ink-200/70 pt-6">
      {result.steps && result.steps.length > 0 && (
        <ul className="space-y-1.5">
          {result.steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2.5 text-[13px]">
              {step.status === "done" ? (
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-signal-positive"
                  aria-hidden="true"
                />
              ) : step.status === "skipped" ? (
                <Minus
                  className="mt-0.5 h-4 w-4 shrink-0 text-ink-300"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-signal-high"
                  aria-hidden="true"
                />
              )}
              <span
                className={
                  step.status === "done"
                    ? "font-medium text-ink-800"
                    : "text-ink-500"
                }
              >
                {step.label}
                {step.detail && (
                  <span className="text-ink-400"> — {step.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p
        role="status"
        className={`mt-4 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${
          result.ok
            ? "border-signal-positive/30 bg-signal-positive/5 text-ink-700"
            : "border-signal-medium/40 bg-signal-medium/5 text-ink-700"
        }`}
      >
        {result.needs ? (
          <>
            <strong className="font-semibold">{result.needs.title}.</strong>{" "}
            {result.needs.detail}
          </>
        ) : (
          result.message
        )}
      </p>

      {result.ok && result.previewUrl && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a
            href={result.previewUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary !min-h-[40px] !px-4 !text-[13px]"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Open preview
          </a>
          {result.leadId && (
            <Link
              href={`/admin/leads/${result.leadId}`}
              className="btn-ghost !min-h-[40px] !px-4 !text-[13px]"
            >
              Copy message & details
            </Link>
          )}
          <button
            type="button"
            onClick={() => void onCopy(result.previewUrl ?? "")}
            className="btn-ghost !min-h-[40px] !px-4 !text-[13px]"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      )}

      {!result.ok && result.leadId && (
        <div className="mt-4">
          <Link
            href={`/admin/leads/${result.leadId}`}
            className="btn-secondary !min-h-[40px] !px-4 !text-[13px]"
          >
            Open the lead
          </Link>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Funnel                                                                     */
/* -------------------------------------------------------------------------- */

function FunnelStats({ data }: { data: CareerPipelineData }) {
  const { stats } = data;

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Total leads" value={stats.totalLeads} />
        <Metric label="Previews generated" value={stats.previewsGenerated} />
        <Metric
          label="Preview open rate"
          value={`${stats.openRate}%`}
          hint={`${stats.previewsOpened} of ${stats.previewsSent} sent`}
        />
        <Metric
          label="Repeat visit rate"
          value={`${stats.repeatRate}%`}
          hint={`${stats.repeatVisitors} came back`}
        />
        <Metric
          label="Offer CTR"
          value={`${stats.offerCtr}%`}
          hint={`${stats.offersViewed} reached the offer`}
        />
        <Metric label="Checkout starts" value={stats.checkoutStarts} />
        <Metric label="Customers" value={stats.customers} />
        <Metric
          label="Lead → customer"
          value={`${stats.leadToCustomer}%`}
        />
      </div>

      {/* Revenue per lead against cost per lead — the number the whole
          system exists to move. */}
      <div className="card grid gap-4 p-5 sm:grid-cols-3">
        <div>
          <div className="eyebrow">Revenue</div>
          <div className="num mt-1.5 text-2xl font-bold text-ink-900">
            {formatPrice(stats.revenue, stats.currency, "en")}
          </div>
        </div>
        <div>
          <div className="eyebrow">Revenue per lead</div>
          <div className="num mt-1.5 text-2xl font-bold text-signal-positive">
            {formatPrice(stats.revenuePerLead, stats.currency, "en")}
          </div>
        </div>
        <div>
          <div className="eyebrow">AI cost per lead</div>
          <div className="num mt-1.5 text-2xl font-bold text-ink-900">
            ${stats.costPerLead.toFixed(4)}
          </div>
          <div className="mt-0.5 text-[12px] text-ink-400">
            ${stats.aiCost.toFixed(4)} total
          </div>
        </div>
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="card p-4">
      <div className="eyebrow">{label}</div>
      <div className="num mt-1.5 text-2xl font-bold text-ink-900">{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-ink-400">{hint}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Table                                                                      */
/* -------------------------------------------------------------------------- */

const STAGE_STYLES: Record<FunnelStage, string> = {
  new: "border-ink-200 bg-ink-50 text-ink-500",
  processing: "border-ink-200 bg-ink-50 text-ink-500",
  ready: "border-accent-200 bg-accent-50 text-accent-800",
  needs_review: "border-signal-medium/40 bg-signal-medium/10 text-signal-medium",
  sent: "border-accent-200 bg-accent-50 text-accent-800",
  opened: "border-accent-300 bg-accent-50 text-accent-800",
  engaged: "border-signal-medium/40 bg-signal-medium/10 text-signal-medium",
  hot: "border-signal-high/40 bg-signal-high/10 text-signal-high",
  checkout: "border-signal-high/50 bg-signal-high/15 text-signal-high",
  won: "border-signal-positive/30 bg-signal-positive/10 text-signal-positive",
  lost: "border-ink-200 bg-white text-ink-400",
};

function LeadTable({ leads }: { leads: readonly CareerLeadRow[] }) {
  // Sorted by conversion score: the only question this table answers is who
  // to work on next.
  const sorted = [...leads].sort(
    (a, b) =>
      b.conversionScore - a.conversionScore ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  if (sorted.length === 0) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[15px] font-semibold text-ink-700">No leads yet.</p>
        <p className="mt-1.5 text-[14px] text-ink-500">
          Paste a LinkedIn profile URL above to create the first one.
        </p>
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      {/* Horizontal scroll is contained here so the page body never scrolls
          sideways on a phone. */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-ink-200 bg-ink-50/60 text-left">
              <Th>Lead</Th>
              <Th>Career</Th>
              <Th align="right">Score</Th>
              <Th>Status</Th>
              <Th align="right">Visits</Th>
              <Th>Offer</Th>
              <Th align="right">Value</Th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((lead) => (
              <tr
                key={lead.previewId ?? lead.leadId}
                className="border-b border-ink-200/60 last:border-0 hover:bg-ink-50/50"
              >
                <td className="px-4 py-3">
                  <Link
                    href={`/admin/leads/${lead.leadId}`}
                    className="font-semibold text-ink-900 hover:text-accent-700"
                  >
                    {lead.name}
                  </Link>
                  {lead.presenceScore !== null && (
                    <div className="num mt-0.5 text-[12px] text-ink-400">
                      Presence {lead.presenceScore}/100
                    </div>
                  )}
                </td>

                <td className="max-w-[240px] px-4 py-3 text-ink-600">
                  <span className="line-clamp-2">{lead.careerLine ?? "—"}</span>
                </td>

                <td className="px-4 py-3 text-right">
                  <span className="num font-bold text-ink-900">
                    {lead.conversionScore}
                  </span>
                </td>

                <td className="px-4 py-3">
                  <span
                    className={`inline-flex shrink-0 items-center rounded-lg border px-2 py-1 text-[12px] font-semibold ${STAGE_STYLES[lead.stage]}`}
                  >
                    {FUNNEL_LABELS[lead.stage].en}
                  </span>
                </td>

                <td className="num px-4 py-3 text-right text-ink-700">
                  {lead.views}
                </td>

                <td className="px-4 py-3 text-ink-600">
                  {lead.offerPackageId ? (
                    <>
                      {PACKAGE_SHORT[lead.offerPackageId] ?? lead.offerPackageId}
                      {lead.offerConfidence !== null && (
                        <span className="num text-ink-400">
                          {" "}
                          {Math.round(lead.offerConfidence * 100)}%
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>

                <td className="num px-4 py-3 text-right font-semibold text-ink-900">
                  {lead.orderAmount !== null && lead.orderStatus === "paid"
                    ? formatPrice(
                        lead.orderAmount,
                        lead.orderCurrency ?? "SAR",
                        "en",
                      )
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const PACKAGE_SHORT: Record<string, string> = {
  intelligence_review: "Review",
  full_transformation: "CV rewrite",
  career_presence: "Career presence",
};

function Th({
  children,
  align = "left",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      scope="col"
      className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
