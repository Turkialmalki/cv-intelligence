"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { CareerArtifacts } from "@/lib/career/artifacts";
import type { HeroCopy, PersonalNote } from "@/lib/career/note";
import type {
  ShowroomFullCV,
  ShowroomIntelligence,
  ShowroomOffer,
  ShowroomPresence,
} from "@/lib/career/showroomContract";
import { themeVars, type CareerVisualTheme } from "@/lib/career/visualTheme";
import { LOCALE_STORAGE_KEY, useLocale } from "@/lib/i18n/context";
import { formatPrice, type ServicePackage } from "@/lib/packages/client";

import { CVPreview } from "./artifacts/CVPreview";
import { FullCVPreview, type ExtractionAttempt } from "./artifacts/FullCVPreview";
import { LinkedInPreview } from "./artifacts/LinkedInPreview";
import { PortfolioPreview } from "./artifacts/PortfolioPreview";
import { ArtifactLightbox } from "./bento/ArtifactLightbox";
import { StickyUnlockBar, SwipeRow, SWIPE_ITEM, useVisibility } from "./showroom/mobile";
import {
  ArtifactCard,
  ClosingCard,
  DomainStack,
  GapPanel,
  HeroPoster,
  IdentityPoster,
  MetricStrip,
  NotePanel,
  ScorePanel,
  ServiceCard,
  StoryPanel,
  TransformPanel,
  UnlockPanel,
  type DeliverableState,
} from "./showroom/tiles";
import { copyFor } from "./copy";
import { useCareerTracking, useSectionView } from "./useCareerTracking";

/**
 * The career showroom.
 *
 * This page is sent unsolicited to a professional who did not ask for it, and
 * it has about ten seconds to make seven things obvious: this is me, this is
 * what is weak, this is what I could look like, here is my new CV, my new
 * LinkedIn, my future personal page, and here is the one thing I can buy
 * right now.
 *
 * It is not a report and it is not a dashboard. The earlier versions failed
 * commercially for a reason that had nothing to do with polish: a column of
 * white cards each carrying a label and a paragraph reads as an audit, and
 * nobody buys from an audit of themselves. So the composition here is a
 * showroom — one dense grid, edge-to-edge surfaces, the person's own face or
 * monogram at poster scale, their own domains set as display type, and their
 * three generated artifacts sitting side by side with prices on them.
 *
 * ## Art direction is per person
 *
 * The palette, the ground colour and the abstract graphic all come from
 * {@link CareerVisualTheme}, which is derived from the persona and career
 * themes their own evidence produced. A telecom engineer and an HR manager
 * get genuinely different pages. This is not decoration: a page that looks
 * identical for everyone announces that it was generated, and the entire
 * persuasive claim here is that it was not.
 *
 * ## What the browser is sent
 *
 * Derived statements and generated artifacts. Never the evidence corpus,
 * never the raw profile, and never the rewriting of any role past the first.
 * The locked content is not hidden with CSS — it was never serialised into
 * this page, so the placeholder bars have nothing behind them to reveal.
 *
 * ## Tiles are conditional and the grid reflows
 *
 * A thin profile omits cards rather than rendering empty ones, which is why
 * placement lives on each card as a span class rather than in a fixed
 * template. `grid-auto-flow: dense` lets the neighbours close the gap.
 */

export interface CareerPreviewData {
  token: string;
  firstName: string | null;
  /*
   * Narrowed on the server. These are not the domain types.
   *
   * `CareerPresenceAnalysis` and `CareerIntelligence` both carry `evidence`
   * fields holding verbatim text from the person's own profile, kept so the
   * quality gate can trace a claim to its source. Passing the full objects
   * shipped all of it to the browser — invisible, but present in the HTML and
   * the RSC payload. See `showroomContract.ts`.
   */
  presence: ShowroomPresence;
  intelligence: ShowroomIntelligence;
  offer: ShowroomOffer;
  primaryPackage: ServicePackage | null;
  secondaryPackage: ServicePackage | null;
  /** Everything active, for the service row. Prices are database-owned. */
  packages: ServicePackage[];
  /** The entry product. Null when the row has not been seeded yet. */
  cvUnlockPackage: ServicePackage | null;
  /** Package ids this lead has already paid for. Drives the unlock states. */
  purchasedPackageIds: string[];
  preferredLocale: "en" | "ar";
  artifacts: CareerArtifacts;
  /**
   * The whole rebuilt CV, rendered for free.
   *
   * Null when the rewrite did not pass its grounding gate, in which case the
   * page falls back to the gated `artifacts.cv` — one role shown, the rest
   * sold. A smaller offer, and an honest one.
   */
  fullCv: ShowroomFullCV | null;
  /**
   * What the watermark says — the site's own host, resolved on the server.
   *
   * Passed in rather than read from `window.location` so the mark is identical
   * in the server HTML and after hydration, and so a screenshot taken on a
   * preview deployment does not advertise a preview deployment.
   */
  watermarkLabel: string;
  note: PersonalNote;
  /** Generated per person — never the same sentence twice. */
  hero: HeroCopy;
  /** Per-person art direction, derived on the server from their evidence. */
  theme: CareerVisualTheme;
  snapshot: {
    years: number | null;
    roles: number;
    skills: number;
    themes: Array<{ en: string; ar: string }>;
    strengthCount: number;
    opportunityCount: number;
  };
  /** Validated upstream — never a location or a competency. */
  displayTitle: string | null;
  profileImageUrl: string | null;
}

type ArtifactKind = "cv" | "linkedin" | "portfolio";

export function CareerPreviewExperience(data: CareerPreviewData) {
  const { locale, setLocale } = useLocale();
  const tracker = useCareerTracking(data.token);

  /**
   * The language of the first paint.
   *
   * The reader's locale lives in localStorage, so the server cannot know it.
   * Rendering the *prepared* language on the server and on the first client
   * render keeps hydration clean and removes the English-then-Arabic flip a
   * preview written for a Riyadh prospect used to open with.
   */
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const effectiveLocale = mounted ? locale : data.preferredLocale;
  const isArabic = effectiveLocale === "ar";
  const dir = isArabic ? "rtl" : "ltr";
  const t = copyFor(effectiveLocale);
  const pick = (en: string, ar: string) => (isArabic ? ar : en);

  const [open, setOpen] = useState<ArtifactKind | null>(null);
  /**
   * Set when an extraction attempt was intercepted.
   *
   * Latches on and is never cleared: once somebody has tried to copy their CV,
   * the purchase bar staying available is the correct state for the rest of
   * the visit. It is a nudge rather than a modal — nothing is taken over, and
   * the reader can keep reading.
   */
  const [unlockNudge, setUnlockNudge] = useState(false);
  const [checkoutState, setCheckoutState] = useState<"idle" | "pending" | "error">(
    "idle",
  );

  const beforeAfterRef = useSectionView(tracker, "before_after_viewed");
  const cvCardRef = useSectionView(tracker, "cv_card_viewed");
  const closingRef = useSectionView(tracker, "complete_presence_viewed");
  const fullCvRef = useSectionView(tracker, "full_cv_viewed");

  // Drives the phone purchase bar: armed once the CV has been reached,
  // silenced while the real unlock panel is in front of the reader.
  const cvVisibility = useVisibility();
  const unlockVisibility = useVisibility();

  // A preview prepared in Arabic opens in Arabic — unless this reader has
  // already chosen a language, which always wins.
  useEffect(() => {
    if (data.preferredLocale === locale) return;
    try {
      if (window.localStorage.getItem(LOCALE_STORAGE_KEY) !== null) return;
    } catch {
      return;
    }
    setLocale(data.preferredLocale);
    // Runs once, on the reader's first visit only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { presence, intelligence, offer, artifacts, snapshot, theme } = data;

  const openArtifact = useCallback(
    (kind: ArtifactKind) => {
      setOpen(kind);
      tracker.track(
        kind === "cv"
          ? "cv_preview_viewed"
          : kind === "linkedin"
            ? "linkedin_preview_viewed"
            : "portfolio_preview_viewed",
      );
    },
    [tracker],
  );

  const startCheckout = useCallback(
    async (packageId: string) => {
      tracker.track("cta_clicked", { packageId });
      tracker.track("pricing_viewed", { packageId });
      setCheckoutState("pending");
      try {
        const response = await fetch("/api/career/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: data.token,
            packageId,
            locale: effectiveLocale,
          }),
        });
        const payload = (await response.json()) as { url?: string };
        if (response.ok && payload.url) {
          window.location.href = payload.url;
          return;
        }
        setCheckoutState("error");
      } catch {
        setCheckoutState("error");
      }
    },
    [data.token, effectiveLocale, tracker],
  );

  /* --- Content decisions, made once ------------------------------------- */

  const domains = useMemo(
    () => snapshot.themes.map((entry) => (isArabic ? entry.ar : entry.en)),
    [snapshot.themes, isArabic],
  );

  const owns = useCallback(
    (...ids: string[]) => ids.some((id) => data.purchasedPackageIds.includes(id)),
    [data.purchasedPackageIds],
  );

  // The CV is unlocked by the entry product or by anything that contains it.
  // Mirrors `grantsCvExport` in `career/entitlement.ts`, which is the copy
  // that actually decides — this one only chooses what to draw.
  const cvOwned = owns("cv_unlock", "full_transformation", "career_presence");

  /*
   * Somebody tried to take the document.
   *
   * The highest-intent moment on the page: they have read their own rebuilt
   * CV and are trying to get it out. So the response is not an error — it is
   * the offer, brought to them, at the exact moment they demonstrated they
   * want it.
   *
   * A purchaser is left alone entirely. They bought the file; intercepting
   * their copy would be punishing them for having paid.
   */
  const onExtractionAttempt = useCallback(
    (attempt: ExtractionAttempt) => {
      if (cvOwned) return;
      tracker.track("cv_copy_blocked", { via: attempt });
      setUnlockNudge(true);
    },
    [cvOwned, tracker],
  );
  const linkedinOwned = owns("career_presence");
  const portfolioOwned = owns("career_presence");

  const stateLabel = (state: DeliverableState) =>
    state === "purchased"
      ? t.srStatePurchased
      : state === "in_progress"
        ? t.srStateInProgress
        : state === "delivered"
          ? t.srStateDelivered
          : state === "locked"
            ? t.srStateLocked
            : t.srStatePreview;

  const priceOf = (servicePackage: ServicePackage | null) =>
    servicePackage && servicePackage.price !== null
      ? formatPrice(servicePackage.price, servicePackage.currency, effectiveLocale)
      : t.priceOnRequest;

  const hasStory = artifacts.map.stages.length > 0;
  const hasTransform = Boolean(intelligence.transformation);
  const hasPortfolio = artifacts.portfolio.sections.length > 0;

  /*
   * Real counts of what the finished CV carries beyond this page.
   *
   * Every figure is the generator's own count of withheld material, so the
   * placeholder bars represent something that genuinely exists. A block that
   * claims withheld content where there is none would be the one dishonest
   * object on a page built to be checkable.
   */
  const lockedLines: Array<{ label: string; bars: number } | null> = [
    artifacts.cv.summary
      ? null
      : { label: t.srCvLockedSummary, bars: 3 },
    artifacts.cv.remaining.bullets > 0
      ? { label: t.srCvLockedExperience, bars: artifacts.cv.remaining.bullets }
      : null,
    intelligence.lockedOpportunities.length > 0
      ? {
          label: t.srCvLockedRecommendations,
          bars: intelligence.lockedOpportunities.length,
        }
      : null,
  ];
  const withheld = lockedLines.filter(
    (entry): entry is { label: string; bars: number } => entry !== null,
  );

  const metrics = [
    snapshot.years !== null && snapshot.years >= 1
      ? {
          value: Math.round(snapshot.years),
          suffix: "+",
          label: t.srMetricYears,
        }
      : null,
    domains.length > 0
      ? { value: domains.length, label: t.srMetricDomains }
      : null,
    snapshot.skills > 0
      ? { value: snapshot.skills, label: t.srMetricSkills }
      : snapshot.roles > 0
        ? { value: snapshot.roles, label: t.srMetricRoles }
        : null,
  ].filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  // The lower service row. The entry product is excluded — it has its own
  // panel beside the CV, and offering it twice at two sizes reads as a
  // pricing page.
  const services = data.packages
    .filter((entry) => entry.id !== "cv_unlock")
    .slice(0, 3);

  const presencePackage =
    data.packages.find((entry) => entry.id === "career_presence") ??
    data.primaryPackage;

  const unlockPackage = data.cvUnlockPackage ?? data.primaryPackage;

  return (
    <div
      className="showroom min-h-dvh"
      dir={dir}
      lang={effectiveLocale}
      style={themeVars(theme)}
    >
      {/* ---------------------------------------------------------------- */}
      {/* Header — minimal glass. The page is about them, not about me.     */}
      {/* ---------------------------------------------------------------- */}
      <header className="sticky top-0 z-30 backdrop-blur-md">
        <div
          className="mx-auto flex w-full max-w-[1420px] items-center justify-between gap-4 px-4 py-4 sm:px-7"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}
        >
          <div className="min-w-0">
            <p className="text-[13px] font-black tracking-[-0.01em] text-white rtl:tracking-normal">
              {t.noteSignature}
            </p>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/40 rtl:tracking-normal">
              {t.srPractice}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/35 sm:inline rtl:tracking-normal">
              {t.srPrivate}
            </span>
            <button
              type="button"
              onClick={() => setLocale(isArabic ? "en" : "ar")}
              className="rounded-full px-3 py-1.5 text-[12px] font-bold text-white/70 ring-1 ring-white/12 transition hover:bg-white/10 hover:text-white"
            >
              {isArabic ? "English" : "العربية"}
            </button>
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------------- */}
      {/* One composition                                                   */}
      {/* ---------------------------------------------------------------- */}
      <main
        className="mx-auto grid w-full max-w-[1420px] grid-cols-1 gap-3 px-4 pb-24 pt-4 sm:gap-4 sm:px-7 lg:grid-cols-12"
        style={{ gridAutoFlow: "row dense" }}
      >
        {/* ---- The fold: who they are, what this is, where they stand ---- */}
        <IdentityPoster
          className="lg:col-span-4 lg:row-span-2"
          name={artifacts.linkedin.name}
          initials={artifacts.linkedin.initials}
          imageUrl={data.profileImageUrl}
          title={data.displayTitle}
          years={snapshot.years}
          yearsLabel={pick("years", "سنوات")}
          domains={domains}
          theme={theme}
          seed={data.token}
        />

        <HeroPoster
          className="lg:col-span-8"
          eyebrow={t.eyebrow}
          headline={pick(data.hero.headline, data.hero.headlineAr)}
          domains={domains}
          theme={theme}
          seed={data.token}
          delay={0.06}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4 lg:col-span-8">
          <ScorePanel
            score={presence.score}
            gap={presence.gap}
            label={t.heroScoreLabel}
            gapLabel={t.bentoGapSuffix}
            incompleteTitle={t.bentoScoreIncompleteTitle}
            incompleteBody={t.bentoScoreIncompleteBody}
            delay={0.12}
          />

          {domains.length > 0 ? (
            <DomainStack
              label={t.srDomainsLabel}
              domains={domains}
              theme={theme}
              seed={data.token}
              delay={0.16}
            />
          ) : null}

          <GapPanel
            className={domains.length > 0 ? "" : "sm:col-span-2"}
            label={t.bentoOpportunityLabel}
            statement={pick(
              intelligence.biggestProblem.en,
              intelligence.biggestProblem.ar,
            )}
            items={intelligence.lockedOpportunities.map((entry) => ({
              id: entry.id,
              label: pick(entry.label, entry.labelAr),
            }))}
            lockedLabel={t.srGapLocked}
            delay={0.2}
          />
        </div>

        {metrics.length > 0 && (
          <MetricStrip
            className="lg:col-span-12"
            metrics={metrics}
            delay={0.24}
          />
        )}

        {/* ---- The transformation, and the line their roles already draw ---- */}
        {hasTransform && intelligence.transformation && (
          <div
            ref={beforeAfterRef}
            className={hasStory ? "lg:col-span-8" : "lg:col-span-12"}
          >
            <TransformPanel
              className="h-full"
              label={t.bentoBeforeAfterLabel}
              beforeLabel={t.transformationBefore}
              afterLabel={t.transformationAfter}
              before={intelligence.transformation.current}
              after={intelligence.transformation.proposed}
              qualities={[
                t.srQualityClarity,
                t.srQualitySearch,
                t.srQualityPositioning,
              ]}
              moreLabel={
                intelligence.additionalCount > 0
                  ? t.transformationMore(intelligence.additionalCount)
                  : null
              }
              isRtl={isArabic}
              delay={0.1}
            />
          </div>
        )}

        {hasStory && (
          <StoryPanel
            className={hasTransform ? "lg:col-span-4" : "lg:col-span-12"}
            horizontal={!hasTransform}
            label={t.srStoryLabel}
            stages={artifacts.map.stages.map((stage) => ({
              label: stage.label,
              organization: stage.organization,
              dateText: stage.dateText,
            }))}
            destination={artifacts.map.destination}
            destinationLabel={t.bentoStoryDestination}
            delay={0.14}
          />
        )}

        {/* ---- The three outputs, seen together. This is the argument. ---- */}
        <SwipeRow label={pick("Your generated outputs", "المخرجات المولّدة لك")}>
          <ArtifactCard
            className={`${SWIPE_ITEM} lg:col-span-4`}
            viewRef={(node) => {
              cvCardRef(node);
              cvVisibility.ref(node);
            }}
            label={t.bentoCvLabel}
            title={t.bentoCvTitle}
            state={cvOwned ? "purchased" : "preview"}
            stateLabel={stateLabel(cvOwned ? "purchased" : "preview")}
            price={cvOwned ? null : priceOf(unlockPackage)}
            ctaLabel={t.srOpen}
            onOpen={() => openArtifact("cv")}
            scale={0.5}
            height={330}
            isRtl={isArabic}
            surface="paper"
            delay={0.06}
          >
            <CVPreview cv={artifacts.cv} uiLocale={effectiveLocale} />
          </ArtifactCard>

          <ArtifactCard
            className={`${SWIPE_ITEM} lg:col-span-4`}
            label={t.bentoLinkedinLabel}
            title={t.bentoLinkedinTitle}
            state={linkedinOwned ? "purchased" : "preview"}
            stateLabel={stateLabel(linkedinOwned ? "purchased" : "preview")}
            price={linkedinOwned ? null : priceOf(presencePackage)}
            ctaLabel={t.srOpen}
            onOpen={() => openArtifact("linkedin")}
            scale={0.52}
            height={330}
            isRtl={isArabic}
            surface="raised"
            delay={0.1}
          >
            <LinkedInPreview
              linkedin={artifacts.linkedin}
              hue={artifacts.portfolio.monogramHue}
              theme={theme}
              seed={data.token}
              imageUrl={data.profileImageUrl}
              uiLocale={effectiveLocale}
            />
          </ArtifactCard>

          {hasPortfolio && (
            <ArtifactCard
              className={`${SWIPE_ITEM} lg:col-span-4`}
              label={t.bentoPortfolioLabel}
              title={t.bentoPortfolioTitle}
              state={portfolioOwned ? "purchased" : "preview"}
              stateLabel={stateLabel(portfolioOwned ? "purchased" : "preview")}
              price={portfolioOwned ? null : priceOf(presencePackage)}
              ctaLabel={t.srOpen}
              onOpen={() => openArtifact("portfolio")}
              scale={0.42}
              height={330}
              isRtl={isArabic}
              surface="deep"
              delay={0.14}
            >
              <PortfolioPreview
                portfolio={artifacts.portfolio}
                theme={theme}
                seed={data.token}
                imageUrl={data.profileImageUrl}
              />
            </ArtifactCard>
          )}
        </SwipeRow>

        {/* ---- Their whole CV, rebuilt. The argument, not a description ---- */}
        {data.fullCv ? (
          <section
            ref={fullCvRef}
            className="lg:col-span-12"
            aria-label={pick("Your rebuilt CV", "سيرتك الذاتية بعد إعادة البناء")}
          >
            <div className="mb-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
                {pick("Rebuilt", "بعد إعادة البناء")}
              </p>
              <h2 className="mt-1 text-[22px] font-black leading-tight text-white sm:text-[26px]">
                {pick(
                  "This is your CV, rewritten.",
                  "هذه سيرتك الذاتية بعد إعادة الصياغة.",
                )}
              </h2>
              <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-white/55">
                {pick(
                  "Every role, from your own history. Read all of it — downloading it is what costs.",
                  "كل الأدوار، من سجلك أنت. اقرأها كاملة — التنزيل وحده هو المدفوع.",
                )}
              </p>
            </div>
            <FullCVPreview
              cv={data.fullCv}
              uiLocale={effectiveLocale}
              watermarkLabel={data.watermarkLabel}
              onExtractionAttempt={onExtractionAttempt}
              intercept={!cvOwned}
            />
          </section>
        ) : null}

        {/* ---- The entry purchase, beside a note in my own voice ---- */}
        <div ref={unlockVisibility.ref} className="lg:col-span-5">
          <UnlockSlot
            className="h-full"
            t={t}
            servicePackage={unlockPackage}
            price={priceOf(unlockPackage)}
            compareAt={
              unlockPackage?.compareAt
                ? formatPrice(
                    unlockPackage.compareAt,
                    unlockPackage.currency,
                    effectiveLocale,
                  )
                : null
            }
            lines={withheld}
            features={
              unlockPackage
                ? isArabic
                  ? unlockPackage.featuresAr
                  : unlockPackage.features
                : []
            }
            purchased={cvOwned}
            pending={checkoutState === "pending"}
            onCta={() => {
              tracker.track("cv_unlock_clicked");
              if (unlockPackage) void startCheckout(unlockPackage.id);
            }}
            isArabic={isArabic}
          />
        </div>

        <NotePanel
          className="lg:col-span-7"
          label={t.noteTitle}
          body={pick(data.note.en, data.note.ar)}
          signature={t.noteSignature}
          role={t.srPractice}
          isArabic={isArabic}
          delay={0.08}
        />

        {/* ---- Everything else I could build, and the close ---- */}
        {services.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4 lg:col-span-5 lg:grid-cols-1">
            {services.map((servicePackage, index) => (
              <ServiceCard
                key={servicePackage.id}
                name={pick(servicePackage.name, servicePackage.nameAr)}
                description={pick(
                  servicePackage.tagline,
                  servicePackage.taglineAr,
                )}
                price={priceOf(servicePackage)}
                ctaLabel={pick(
                  servicePackage.ctaLabel || t.offerCta,
                  servicePackage.ctaLabelAr || t.offerCta,
                )}
                onCta={() => {
                  if (servicePackage.id === "career_presence") {
                    tracker.track("complete_presence_clicked");
                  } else {
                    tracker.track("linkedin_offer_clicked");
                  }
                  void startCheckout(servicePackage.id);
                }}
                owned={owns(servicePackage.id)}
                ownedLabel={t.srServiceOwned}
                pending={checkoutState === "pending"}
                delay={0.06 + index * 0.05}
              />
            ))}
          </div>
        )}

        <ClosingCard
          className={services.length > 0 ? "lg:col-span-7" : "lg:col-span-12"}
          viewRef={closingRef}
          eyebrow={t.srClosingEyebrow}
          title={t.srClosingTitle}
          items={[
            pick("CV", "السيرة"),
            pick("LinkedIn", "لينكدإن"),
            pick("Portfolio", "الصفحة"),
          ]}
          /*
            The offer engine's own sentence, which was written from this
            person's evidence, in preference to the generic close. Generic
            closing copy is the last thing a reader sees and the easiest
            place to give away that the page was assembled.
          */
          body={pick(offer.reason, offer.reasonAr) || t.srClosingBody}
          price={presencePackage ? priceOf(presencePackage) : null}
          ctaLabel={pick(
            presencePackage?.ctaLabel || t.srClosingCta,
            presencePackage?.ctaLabelAr || t.srClosingCta,
          )}
          onCta={() => {
            tracker.track("complete_presence_clicked");
            if (presencePackage) void startCheckout(presencePackage.id);
          }}
          pending={checkoutState === "pending"}
          theme={theme}
          seed={data.token}
          delay={0.1}
        />

        {checkoutState === "error" && (
          <p
            role="status"
            className="rounded-[16px] bg-white/10 px-4 py-3 text-[13px] text-white/80 lg:col-span-12"
          >
            {pick(
              "Something went wrong opening the checkout. Reply to my message and I'll sort it out.",
              "حدث خطأ أثناء فتح صفحة الدفع. ردّ على رسالتي وسأتولى الأمر.",
            )}
          </p>
        )}

        <p className="px-1 pt-2 text-[11px] leading-relaxed text-white/35 lg:col-span-12">
          {t.evidenceNote} {t.footerNote}
        </p>
      </main>

      {/* ---------------------------------------------------------------- */}
      {/* Phone purchase bar                                                */}
      {/* ---------------------------------------------------------------- */}
      <StickyUnlockBar
        visible={
          !cvOwned &&
          Boolean(unlockPackage) &&
          // Armed by reaching the CV, or by trying to take it — the second is
          // the stronger signal of the two and must not be missed because the
          // reader happened to scroll past the card quickly.
          (cvVisibility.seen || unlockNudge) &&
          !unlockVisibility.visible
        }
        title={t.srStickyPrefix}
        price={priceOf(unlockPackage)}
        ctaLabel={pick("Unlock", "افتح")}
        pending={checkoutState === "pending"}
        onCta={() => {
          tracker.track("cv_unlock_clicked");
          if (unlockPackage) void startCheckout(unlockPackage.id);
        }}
      />

      {/* ---------------------------------------------------------------- */}
      {/* Artifacts, full size                                              */}
      {/* ---------------------------------------------------------------- */}
      <ArtifactLightbox
        open={open === "cv"}
        title={t.bentoCvLabel}
        onClose={() => setOpen(null)}
        closeLabel={t.bentoClose}
      >
        {/* The whole document when the rewrite passed its gate; the gated
            single-role artifact when it did not. */}
        {data.fullCv ? (
          <FullCVPreview
            cv={data.fullCv}
            uiLocale={effectiveLocale}
            watermarkLabel={data.watermarkLabel}
            onExtractionAttempt={onExtractionAttempt}
            intercept={!cvOwned}
          />
        ) : (
          <CVPreview cv={artifacts.cv} uiLocale={effectiveLocale} />
        )}
      </ArtifactLightbox>

      <ArtifactLightbox
        open={open === "linkedin"}
        title={t.bentoLinkedinLabel}
        onClose={() => setOpen(null)}
        closeLabel={t.bentoClose}
      >
        <LinkedInPreview
          linkedin={artifacts.linkedin}
          hue={artifacts.portfolio.monogramHue}
          theme={theme}
          seed={data.token}
          imageUrl={data.profileImageUrl}
          uiLocale={effectiveLocale}
        />
      </ArtifactLightbox>

      <ArtifactLightbox
        open={open === "portfolio"}
        title={t.bentoPortfolioLabel}
        onClose={() => setOpen(null)}
        closeLabel={t.bentoClose}
      >
        <PortfolioPreview
          portfolio={artifacts.portfolio}
          theme={theme}
          seed={data.token}
          imageUrl={data.profileImageUrl}
        />
      </ArtifactLightbox>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * The unlock panel, or an honest substitute when there is nothing to sell.
 *
 * If the entry product has not been seeded into `service_packages` yet, the
 * page must not invent one. It falls back to the recommendation in my own
 * words, which is what the offer engine produced anyway.
 */
function UnlockSlot({
  t,
  servicePackage,
  price,
  compareAt,
  lines,
  features,
  purchased,
  pending,
  onCta,
  isArabic,
  className,
}: {
  t: ReturnType<typeof copyFor>;
  servicePackage: ServicePackage | null;
  price: string;
  compareAt: string | null;
  lines: Array<{ label: string; bars: number }>;
  features: string[];
  purchased: boolean;
  pending: boolean;
  onCta: () => void;
  isArabic: boolean;
  className?: string;
}) {
  if (!servicePackage) {
    return (
      <NotePanel
        className={className}
        label={t.offerTitle}
        body={t.offerNoneTitle}
        signature={t.noteSignature}
        role={t.srPractice}
        isArabic={isArabic}
      />
    );
  }

  return (
    <UnlockPanel
      className={className}
      label={t.srCvUnlockLabel}
      title={t.srCvUnlockTitle}
      price={price}
      compareAt={compareAt}
      lines={lines}
      features={features}
      ctaLabel={
        (isArabic ? servicePackage.ctaLabelAr : servicePackage.ctaLabel) ||
        t.srUnlockCta
      }
      onCta={onCta}
      pending={pending}
      purchased={purchased}
      purchasedTitle={t.srCvPurchasedTitle}
      purchasedBody={t.srCvPurchasedBody}
    />
  );
}
