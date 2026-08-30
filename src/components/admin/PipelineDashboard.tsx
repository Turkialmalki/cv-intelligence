"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ExternalLink, LogOut, Plus, Search } from "lucide-react";

import { scoreColor } from "@/components/report/ScoreGauge";
import type { PipelineData, PipelineLead } from "@/lib/admin/pipeline";
import { LEAD_STATUS_LABELS, LEAD_STATUSES } from "@/lib/crm/status";
import type { DueFollowUp } from "@/lib/followups/repository";
import { FOLLOW_UP_LABELS } from "@/lib/followups/engine";
import { createClient } from "@/lib/supabase/browser";

import {
  ActionButton,
  Stat,
  StatusBadge,
  TemperatureBadge,
} from "./primitives";

type TemperatureFilter = "all" | "hot" | "warm" | "cold" | "converted";
type ScoreFilter = "all" | "high" | "mid" | "low";
type DateFilter = "all" | "7d" | "30d";

/**
 * The pipeline dashboard.
 *
 * Answers, in order: what needs doing today, who is worth contacting, and how
 * the business is performing. Follow-ups due come before the lead table
 * because they are the only part of the page with a deadline.
 */
export function PipelineDashboard({
  data,
  due,
  adminEmail,
  onSendFollowUp,
}: {
  data: PipelineData;
  due: DueFollowUp[];
  adminEmail: string;
  onSendFollowUp: (followUpId: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [temperature, setTemperature] = useState<TemperatureFilter>("all");
  const [score, setScore] = useState<ScoreFilter>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [packageFilter, setPackageFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");

  const packages = useMemo(
    () =>
      [...new Set(data.leads.map((lead) => lead.packageId).filter(Boolean))] as string[],
    [data.leads],
  );

  const rows = useMemo(() => {
    const now = Date.now();
    return data.leads.filter((lead) => {
      if (status !== "all" && lead.status !== status) return false;
      if (temperature !== "all" && lead.temperature !== temperature) return false;

      if (score !== "all") {
        const value = lead.overallScore;
        if (value === null) return false;
        if (score === "high" && value < 80) return false;
        if (score === "mid" && (value < 60 || value >= 80)) return false;
        if (score === "low" && value >= 60) return false;
      }

      if (dateFilter !== "all") {
        const days = dateFilter === "7d" ? 7 : 30;
        if (
          new Date(lead.createdAt).getTime() <
          now - days * 24 * 60 * 60 * 1000
        ) {
          return false;
        }
      }

      if (packageFilter !== "all" && lead.packageId !== packageFilter) {
        return false;
      }

      if (paymentFilter === "paid" && lead.orderStatus !== "paid") return false;
      if (paymentFilter === "unpaid" && lead.orderStatus === "paid") return false;

      if (query.trim()) {
        const needle = query.trim().toLowerCase();
        const haystack =
          `${lead.name} ${lead.email} ${lead.targetRole ?? ""} ${lead.targetCompany ?? ""}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }

      return true;
    });
  }, [
    data.leads,
    status,
    temperature,
    score,
    dateFilter,
    packageFilter,
    paymentFilter,
    query,
  ]);

  const signOut = async () => {
    try {
      await createClient().auth.signOut();
      router.refresh();
    } catch {
      // The session cookie expires regardless.
    }
  };

  const money = (amount: number, currency: string) => {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(amount);
    } catch {
      return `${amount} ${currency}`;
    }
  };

  return (
    <div className="min-h-dvh bg-ink-50/40">
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <div>
            <div className="text-[15px] font-bold text-ink-900">Pipeline</div>
            <div className="text-[12px] text-ink-500">{adminEmail}</div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/leads/new"
              className="btn-primary !min-h-[40px] !px-3.5 !text-[13px]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add lead
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              className="btn-ghost !min-h-[40px] !px-3 !text-[13px]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="container-page space-y-6 py-8">
        {!data.available && (
          <p className="card border-signal-medium/30 bg-signal-medium/5 p-4 text-[13px] text-ink-700">
            The database is not reachable, so the pipeline is empty. Check the
            Supabase environment variables.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <Stat label="Leads" value={data.stats.leads} />
          <Stat label="Reports" value={data.stats.reportsGenerated} />
          <Stat label="Sent" value={data.stats.reportsSent} />
          <Stat label="Viewed" value={data.stats.reportsViewed} />
          <Stat label="Hot" value={data.stats.hotLeads} />
          <Stat label="Paid" value={data.stats.paid} />
          <Stat
            label="Revenue"
            value={money(data.stats.revenue, data.stats.currency)}
            hint={
              data.stats.averageOrderValue > 0
                ? `AOV ${money(data.stats.averageOrderValue, data.stats.currency)}`
                : undefined
            }
          />
          <Stat
            label="Conversion"
            value={`${data.stats.conversionRate}%`}
            hint="lead → paid"
          />
        </div>

        {/* Deadline-bearing work first. */}
        {due.length > 0 && (
          <section className="card p-5">
            <h2 className="text-[15px] font-bold text-ink-900">
              Follow-ups due
              <span className="num ms-2 text-[13px] font-semibold text-ink-400">
                {due.length}
              </span>
            </h2>
            <ul className="mt-4 divide-y divide-ink-200/70">
              {due.map((followUp) => (
                <li
                  key={followUp.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/admin/leads/${followUp.leadId}`}
                      className="text-[14px] font-semibold text-ink-900 hover:underline"
                    >
                      {followUp.leadName || followUp.leadEmail}
                    </Link>
                    <div className="text-[12px] text-ink-500">
                      {FOLLOW_UP_LABELS[followUp.kind].en} · due{" "}
                      {new Date(followUp.dueAt).toLocaleDateString("en-GB")}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <ActionButton
                      label="Send now"
                      pendingLabel="Sending…"
                      onRun={() => onSendFollowUp(followUp.id)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Filters */}
        <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <label className="relative sm:col-span-2">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, email, role or company"
              className="field !py-2 !ps-9 !text-[13px]"
              aria-label="Search leads"
            />
          </label>

          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="field !py-2 !text-[13px]"
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            {LEAD_STATUSES.map((value) => (
              <option key={value} value={value}>
                {LEAD_STATUS_LABELS[value].en} ({data.statusCounts[value]})
              </option>
            ))}
          </select>

          <select
            value={temperature}
            onChange={(event) =>
              setTemperature(event.target.value as TemperatureFilter)
            }
            className="field !py-2 !text-[13px]"
            aria-label="Filter by temperature"
          >
            <option value="all">Any temperature</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
            <option value="converted">Converted</option>
          </select>

          <select
            value={score}
            onChange={(event) => setScore(event.target.value as ScoreFilter)}
            className="field !py-2 !text-[13px]"
            aria-label="Filter by score"
          >
            <option value="all">Any score</option>
            <option value="high">80 and above</option>
            <option value="mid">60 to 79</option>
            <option value="low">Below 60</option>
          </select>

          <select
            value={dateFilter}
            onChange={(event) => setDateFilter(event.target.value as DateFilter)}
            className="field !py-2 !text-[13px]"
            aria-label="Filter by date"
          >
            <option value="all">Any date</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>

          <select
            value={packageFilter}
            onChange={(event) => setPackageFilter(event.target.value)}
            className="field !py-2 !text-[13px]"
            aria-label="Filter by package"
          >
            <option value="all">Any package</option>
            {packages.map((id) => (
              <option key={id} value={id}>
                {id.replace(/_/g, " ")}
              </option>
            ))}
          </select>

          <select
            value={paymentFilter}
            onChange={(event) => setPaymentFilter(event.target.value)}
            className="field !py-2 !text-[13px]"
            aria-label="Filter by payment"
          >
            <option value="all">Any payment</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Not paid</option>
          </select>
        </div>

        <LeadTable rows={rows} total={data.leads.length} />
      </main>
    </div>
  );
}

function LeadTable({
  rows,
  total,
}: {
  rows: PipelineLead[];
  total: number;
}) {
  if (rows.length === 0) {
    return (
      <div className="card p-10 text-center">
        <p className="text-[14px] text-ink-500">
          {total === 0
            ? "No leads yet. Add the first one to get started."
            : "No leads match these filters."}
        </p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-start">
          <thead>
            <tr className="border-b border-ink-200 bg-ink-50/60 text-start">
              {[
                "Candidate",
                "Target",
                "Score",
                "Status",
                "Temp",
                "Views",
                "Order",
                "",
              ].map((heading) => (
                <th
                  key={heading}
                  scope="col"
                  className="px-4 py-2.5 text-start text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200/70">
            {rows.map((lead) => (
              <tr key={lead.id} className="hover:bg-ink-50/50">
                <td className="px-4 py-3">
                  <Link
                    href={`/admin/leads/${lead.id}`}
                    className="text-[14px] font-semibold text-ink-900 hover:underline"
                  >
                    {lead.name}
                  </Link>
                  <div className="text-[12px] text-ink-400">{lead.email}</div>
                </td>
                <td className="px-4 py-3 text-[13px] text-ink-600">
                  {lead.targetRole ?? "—"}
                  {lead.targetCompany && (
                    <div className="text-[12px] text-ink-400">
                      {lead.targetCompany}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {lead.overallScore === null ? (
                    <span className="text-[13px] text-ink-300">—</span>
                  ) : (
                    <span className="num text-[15px] font-bold" style={{ color: scoreColor(lead.overallScore) }}>
                      {lead.overallScore}
                      <span className="text-[12px] font-medium text-ink-400">
                        {" "}
                        → {lead.potentialScore}
                      </span>
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={lead.status} />
                </td>
                <td className="px-4 py-3">
                  <TemperatureBadge
                    temperature={lead.temperature}
                    score={lead.temperatureScore}
                  />
                </td>
                <td className="num px-4 py-3 text-[13px] text-ink-600">
                  {lead.viewCount}
                </td>
                <td className="px-4 py-3 text-[13px] text-ink-600">
                  {lead.packageId ? (
                    <>
                      <div className="capitalize">
                        {lead.packageId.replace(/_/g, " ")}
                      </div>
                      <div className="text-[12px] text-ink-400">
                        {lead.orderStatus}
                        {lead.fulfillmentStatus &&
                          ` · ${lead.fulfillmentStatus.replace(/_/g, " ")}`}
                      </div>
                    </>
                  ) : (
                    <span className="text-ink-300">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-end">
                  {lead.token && (
                    <a
                      href={`/r/${lead.token}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-500 hover:text-ink-900"
                    >
                      Report
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
