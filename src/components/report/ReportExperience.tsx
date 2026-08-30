"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";

import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import type { AnalysisResult, Severity } from "@/lib/analysis/schema";
import { LOCALE_STORAGE_KEY, useLocale } from "@/lib/i18n/context";
import type { ServicePackage } from "@/lib/packages/client";
import type { DocumentPreview } from "@/lib/report/documentPreview";
import type { ReportNarrative } from "@/lib/report/narrative";

import { AnalysisSequence } from "./AnalysisSequence";
import { CVComparison } from "./CVComparison";
import { DocumentCompare } from "./DocumentCompare";
import { FeedbackWidget } from "./FeedbackWidget";
import { FindingCard } from "./FindingCard";
import { HeadlineFindings } from "./HeadlineFindings";
import { JobMatchPanel } from "./JobMatchPanel";
import { Packages } from "./Packages";
import { GapPanel, PerceptionPanel } from "./Positioning";
import { PriorityActions } from "./PriorityActions";
import { Recommendation } from "./Recommendation";
import { ReportHero } from "./ReportHero";
import { ScoreBreakdown } from "./ScoreBreakdown";
import { StickyCta } from "./StickyCta";
import { Transformation } from "./Transformation";
import { useReportTracking, useSectionView } from "./useReportTracking";

const PACKAGES_ID = "packages";

interface ReportExperienceProps {
  result: AnalysisResult;
  narrative: ReportNarrative;
  packages: ServicePackage[];
  /** Null when the CV text is gone or too thin to compare honestly. */
  documentPreview: DocumentPreview | null;
  token: string;
  candidateName: string | null;
  targetRole: string | null;
  createdAt: string;
  /** Language the report was prepared in, per the lead record. */
  preferredLocale: "en" | "ar";
}

function Section({
  id,
  title,
  subtitle,
  children,
  innerRef,
}: {
  id?: string;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  innerRef?: (node: HTMLElement | null) => void;
}) {
  return (
    <section id={id} ref={innerRef} className="scroll-mt-24 py-10 sm:py-14">
      {title && (
        <h2 className="text-2xl font-bold text-ink-900 sm:text-[1.75rem]">
          {title}
        </h2>
      )}
      {subtitle && (
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink-500">
          {subtitle}
        </p>
      )}
      <div className={title ? "mt-6" : undefined}>{children}</div>
    </section>
  );
}

/**
 * The candidate-facing report.
 *
 * The order is the argument, and it answers the reader's questions in the
 * order they actually ask them:
 *
 *   "What's wrong?"                  → the score pair, then the top three
 *   "Do you understand my CV?"       → their own document, side by side
 *   "Can you improve it?"            → line-level rewrites in their words
 *   "What exactly would you do?"     → positioning, then the full breakdown
 *   "How much?"                      → the recommendation, then the packages
 *
 * The technical breakdown sits *before* the recommendation rather than after
 * the price list: it is the evidence the recommendation rests on, and a
 * reader who wants to audit the reasoning should be able to do it before
 * being asked for money, not after. It stays collapsed because it is the
 * supporting argument, not the opening statement.
 */
export function ReportExperience({
  result,
  narrative,
  packages,
  documentPreview,
  token,
  candidateName,
  targetRole,
  createdAt,
  preferredLocale,
}: ReportExperienceProps) {
  const { t, locale, setLocale } = useLocale();
  const n = t.narrative;

  const [revealed, setRevealed] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<Severity | "all">("all");

  const tracker = useReportTracking(token);
  const transformationRef = useSectionView(
    tracker,
    "transformation",
    "before_after_viewed",
  );
  const pricingRef = useSectionView(tracker, "pricing", "pricing_viewed");
  const positioningRef = useSectionView(tracker, "positioning");
  const recommendationRef = useSectionView(tracker, "recommendation");

  // A report prepared in Arabic opens in Arabic — unless this reader has
  // already chosen a language for themselves, which always wins.
  useEffect(() => {
    if (preferredLocale === locale) return;
    try {
      if (window.localStorage.getItem(LOCALE_STORAGE_KEY) !== null) return;
    } catch {
      return;
    }
    setLocale(preferredLocale);
    // Runs once, on the reader's first visit only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDone = useCallback(() => setRevealed(true), []);

  const scrollToPackages = useCallback(() => {
    document
      .getElementById(PACKAGES_ID)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const onPackageSelected = useCallback(
    (packageId: string) => {
      tracker.track("package_selected", { packageId });
    },
    [tracker],
  );

  const issues = useMemo(
    () => result.findings.filter((f) => f.severity !== "positive"),
    [result.findings],
  );
  const strengths = useMemo(
    () => result.findings.filter((f) => f.severity === "positive"),
    [result.findings],
  );
  const filteredIssues = useMemo(
    () =>
      severityFilter === "all"
        ? issues
        : severityFilter === "positive"
          ? strengths
          : issues.filter((f) => f.severity === severityFilter),
    [severityFilter, issues, strengths],
  );

  const severityFilters: Array<{ key: Severity | "all"; label: string; count: number }> = [
    { key: "all", label: t.report.issuesAll, count: issues.length },
    {
      key: "critical",
      label: t.report.issuesCritical,
      count: issues.filter((f) => f.severity === "critical").length,
    },
    {
      key: "high",
      label: t.report.issuesHigh,
      count: issues.filter((f) => f.severity === "high").length,
    },
    {
      key: "medium",
      label: t.report.issuesMedium,
      count: issues.filter((f) => f.severity === "medium").length,
    },
    { key: "positive", label: t.report.issuesStrengths, count: strengths.length },
  ];

  const scannedOn = new Date(createdAt).toLocaleDateString(
    locale === "ar" ? "ar-SA" : "en-GB",
    { day: "numeric", month: "long", year: "numeric" },
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <AnalysisSequence token={token} onDone={onDone} />

      <SiteHeader showCta={false} />

      <main className="flex-1">
        <ReportHero
          result={result}
          candidateName={candidateName}
          targetRole={targetRole}
          potentialRange={narrative.potentialRange}
          gains={narrative.potentialGains}
          reveal={revealed}
        />

        <div className="container-page">
          {narrative.headlineFindings.length > 0 && (
            <Section title={n.findingsTitle} subtitle={n.findingsSubtitle}>
              <HeadlineFindings findings={narrative.headlineFindings} />
            </Section>
          )}

          {/* The visual comparison comes first: the shape of the page lands
              before any individual line does. The line-level rewrites below
              are the proof behind it. */}
          {documentPreview && (
            <>
              <div className="hairline" />
              <Section
                innerRef={transformationRef}
                title={n.docSectionTitle}
                subtitle={n.docSectionSubtitle}
              >
                <DocumentCompare
                  preview={documentPreview}
                  currentScore={result.overallScore}
                  potentialScore={result.potentialScore}
                  onUnlock={scrollToPackages}
                />
              </Section>
            </>
          )}

          {narrative.transformation.unlocked.length > 0 && (
            <>
              <div className="hairline" />
              <Section
                innerRef={documentPreview ? undefined : transformationRef}
                title={n.transformTitle}
                subtitle={n.transformSubtitle}
              >
                <Transformation
                  preview={narrative.transformation}
                  onUnlock={scrollToPackages}
                />
              </Section>
            </>
          )}

          <div className="hairline" />

          <Section innerRef={positioningRef}>
            <div className="space-y-8 sm:space-y-10">
              <PerceptionPanel copy={narrative.positioning} />
              <div>
                <h2 className="text-2xl font-bold text-ink-900 sm:text-[1.75rem]">
                  {n.gapTitle}
                </h2>
                <div className="mt-6">
                  <GapPanel gap={narrative.gap} />
                </div>
              </div>
            </div>
          </Section>

          <div className="hairline" />

          {/* The complete technical analysis. Collapsed by default: it is
              genuinely useful, and genuinely not the opening argument. */}
          <section className="py-10 sm:py-12">
            <button
              type="button"
              onClick={() => setDetailOpen((open) => !open)}
              aria-expanded={detailOpen}
              className="btn-secondary group w-full sm:w-auto"
            >
              {detailOpen ? n.detailToggleClose : n.detailToggleOpen}
              <ChevronDown
                className={`h-4 w-4 transition-transform ${detailOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>

            {detailOpen && (
              <div className="mt-8 space-y-10">
                {result.priorities.length > 0 && (
                  <div>
                    <h3 className="text-xl font-bold text-ink-900">
                      {t.report.prioritiesTitle}
                    </h3>
                    <div className="mt-5">
                      <PriorityActions priorities={result.priorities} />
                    </div>
                  </div>
                )}

                <div>
                  <h3 className="text-xl font-bold text-ink-900">
                    {t.report.breakdownTitle}
                  </h3>
                  <div className="card mt-5 p-5 sm:p-6">
                    <ScoreBreakdown categories={result.categories} />
                  </div>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-ink-900">
                    {t.report.jobMatchTitle}
                  </h3>
                  <div className="mt-5">
                    <JobMatchPanel jobMatch={result.jobMatch} />
                  </div>
                </div>

                {result.comparison.length > 0 && (
                  <div>
                    <h3 className="text-xl font-bold text-ink-900">
                      {t.report.comparisonTitle}
                    </h3>
                    <div className="mt-5">
                      <CVComparison lines={result.comparison} />
                    </div>
                  </div>
                )}

                <div>
                  <h3 className="text-xl font-bold text-ink-900">
                    {t.report.issuesTitle}
                  </h3>

                  <div className="-mx-5 my-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
                    {severityFilters.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => setSeverityFilter(option.key)}
                        className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold transition-colors ${
                          severityFilter === option.key
                            ? "border-ink-900 bg-ink-900 text-white"
                            : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"
                        }`}
                      >
                        {option.label}
                        <span
                          className={`num text-[12px] ${
                            severityFilter === option.key
                              ? "text-ink-300"
                              : "text-ink-400"
                          }`}
                        >
                          {option.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2.5">
                    {filteredIssues.map((finding, index) => (
                      <FindingCard
                        key={finding.id}
                        finding={finding}
                        defaultOpen={index === 0 && severityFilter === "all"}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>

          <div className="hairline" />

          <Section innerRef={recommendationRef}>
            <Recommendation copy={narrative.recommendation} />
          </Section>

          {packages.length > 0 && (
            <Section
              id={PACKAGES_ID}
              innerRef={pricingRef}
              title={n.packagesTitle}
              subtitle={n.packagesSubtitle}
            >
              <Packages
                packages={packages}
                recommendedForYou={narrative.recommendation.packageId}
                token={token}
                onSelect={onPackageSelected}
              />
            </Section>
          )}

          <div className="pb-16">
            <FeedbackWidget token={token} />
            <p className="mt-6 text-[12px] leading-relaxed text-ink-400">
              {t.report.scannedOn} {scannedOn}. {t.report.privacyNote}
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-400">
              {t.report.disclaimer}
            </p>
          </div>
        </div>
      </main>

      <SiteFooter />

      {packages.length > 0 && <StickyCta targetId={PACKAGES_ID} />}
    </div>
  );
}
