"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { normalizeForMatch } from "@/lib/analysis/text";
import type { CareerVisualTheme } from "@/lib/career/visualTheme";

import { CareerGraphic } from "./Graphic";
import { Eyebrow, Surface } from "./Surface";

/**
 * The showroom's cards.
 *
 * Each one has a different job and, deliberately, a different shape. The
 * previous version had ten variations on "label, heading, paragraph" and it
 * read as a report because that is what a page of labelled paragraphs is.
 * Here the identity card is a poster, the score is typographic, the domains
 * are a stack of large words, the artifacts are objects with a price on them.
 *
 * The rules that do not bend: nothing is shown that the evidence does not
 * support, no locked text is sent to the browser, and no photograph appears
 * unless it is genuinely this person's.
 */

/* -------------------------------------------------------------------------- */
/* Identity poster — the largest visual card                                  */
/* -------------------------------------------------------------------------- */

/**
 * The person, at poster scale.
 *
 * With a real photograph this is the card that does the recognition work:
 * someone opening a link from a stranger and seeing their own face knows
 * within a second that this was not a mail merge. Without one it becomes an
 * art-directed monogram — large initials over a graphic derived from their
 * own career domain — which is the honest substitute. A stock portrait or a
 * generated face beside a real name is the single worst thing this product
 * could put on screen, so neither is reachable from here.
 */
export function IdentityPoster({
  name,
  initials,
  imageUrl,
  title,
  years,
  yearsLabel,
  domains,
  theme,
  seed,
  className,
  delay = 0,
}: {
  name: string | null;
  initials: string | null;
  imageUrl: string | null;
  title: string | null;
  years: number | null;
  yearsLabel: string;
  domains: string[];
  theme: CareerVisualTheme;
  seed: string;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();

  return (
    <Surface variant="bare" className={className} delay={delay}>
      <div className="relative h-full min-h-[320px] w-full sm:min-h-[420px]">
        {imageUrl ? (
          <>
            {/*
              Full bleed, and scaled a touch on hover.

              `object-cover` with a top-weighted origin: portraits put the face
              in the upper third, and centring crops foreheads on tall cards.
            */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <motion.img
              src={imageUrl}
              alt={name ?? "Profile photograph"}
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: "50% 22%" }}
              initial={false}
              whileHover={reduce ? undefined : { scale: 1.04 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            />
            {/*
              A single bottom-weighted scrim, not a wash over the face. The
              reference overlays type on the lower third of its portraits and
              leaves the subject alone; anything heavier looks like a stock
              template.
            */}
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to top, rgba(6,7,15,0.92) 0%, rgba(6,7,15,0.55) 26%, rgba(6,7,15,0.05) 52%, transparent 70%)",
              }}
            />
          </>
        ) : (
          <>
            {/* The monogram poster. Identity gradient, career graphic, initials. */}
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(155deg, var(--sr-primary), var(--sr-secondary) 60%, var(--sr-ground) 100%)",
              }}
            />
            <div className="absolute inset-0 text-white">
              <CareerGraphic style={theme.graphicStyle} seed={seed} opacity={0.5} />
            </div>

            {initials && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span
                  className="select-none text-[26vw] font-black leading-none tracking-[-0.06em] text-white/85 sm:text-[9rem]"
                  aria-hidden="true"
                >
                  {initials}
                </span>
              </div>
            )}

            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to top, rgba(6,7,15,0.88) 0%, rgba(6,7,15,0.3) 34%, transparent 62%)",
              }}
            />
          </>
        )}

        {/* ---- Type, on the lower third ---- */}
        <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7">
          {name && (
            <h2 className="text-[26px] font-black uppercase leading-[0.98] tracking-[-0.02em] text-white sm:text-[34px] rtl:tracking-normal">
              {name}
            </h2>
          )}

          {title && (
            <p className="mt-1.5 text-[13px] font-semibold text-white/75 sm:text-[14px]">
              {title}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {years !== null && years >= 1 && (
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white rtl:tracking-normal">
                <span className="num">{Math.round(years)}+</span> {yearsLabel}
              </span>
            )}
            {domains.slice(0, 2).map((domain) => (
              <span
                key={domain}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55 rtl:tracking-normal"
              >
                {domain}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Hero poster                                                                */
/* -------------------------------------------------------------------------- */

/**
 * The statement card. A magazine cover, not an introduction.
 *
 * The last clause of the headline is painted in the accent — the reference
 * does exactly this ("meets *the sky*") and it is what turns a sentence into
 * a piece of art direction. Splitting on the last few words rather than on a
 * marker keeps it working for copy generated in either language.
 */
export function HeroPoster({
  eyebrow,
  headline,
  domains,
  theme,
  seed,
  className,
  delay = 0,
}: {
  eyebrow: string;
  headline: string;
  domains: string[];
  theme: CareerVisualTheme;
  seed: string;
  className?: string;
  delay?: number;
}) {
  const { lead, tail } = splitHeadline(headline);

  return (
    <Surface variant="paper" className={className} delay={delay}>
      {/* The career graphic, ghosted into the corner rather than behind text. */}
      <div
        className="absolute -end-16 -top-16 h-[260px] w-[260px] text-[color:var(--sr-primary)] opacity-[0.13]"
        aria-hidden="true"
      >
        <CareerGraphic style={theme.graphicStyle} seed={`${seed}-hero`} />
      </div>

      <div className="relative flex h-full flex-col justify-between gap-8 p-6 sm:p-9">
        <Eyebrow>{eyebrow}</Eyebrow>

        <h1 className="max-w-[18ch] text-[30px] font-black leading-[1.03] tracking-[-0.035em] sm:text-[42px] lg:text-[48px] rtl:tracking-normal rtl:leading-[1.25]">
          {lead}
          {tail && (
            <span style={{ color: "var(--sr-primary)" }}>
              {lead ? " " : ""}
              {tail}
            </span>
          )}
        </h1>

        {domains.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {domains.map((domain, index) => (
              <span key={domain} className="flex items-center gap-2.5">
                {index > 0 && (
                  <span
                    className="h-1 w-1 rounded-full bg-[color:var(--sr-ink)]/25"
                    aria-hidden="true"
                  />
                )}
                <span className="text-[12px] font-bold uppercase tracking-[0.13em] text-[color:var(--sr-ink)]/55 rtl:tracking-normal">
                  {domain}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
    </Surface>
  );
}

/**
 * Splits a headline so its final clause can be accented.
 *
 * Prefers a real sentence break — an em dash or a comma near the end — and
 * falls back to the last three words. Arabic headlines are handled by the
 * same rule because word order, not punctuation, is what carries the payload
 * in both.
 */
function splitHeadline(headline: string): { lead: string; tail: string } {
  const trimmed = headline.trim();
  const dash = trimmed.lastIndexOf("—");
  if (dash > trimmed.length * 0.35) {
    return {
      lead: trimmed.slice(0, dash).trim(),
      tail: trimmed.slice(dash).trim(),
    };
  }

  const words = trimmed.split(/\s+/);
  if (words.length < 6) return { lead: trimmed, tail: "" };

  const tailCount = Math.min(3, Math.max(2, Math.round(words.length * 0.28)));
  return {
    lead: words.slice(0, words.length - tailCount).join(" "),
    tail: words.slice(words.length - tailCount).join(" "),
  };
}

/* -------------------------------------------------------------------------- */
/* Score                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The score, typographically.
 *
 * The old circular gauge was the most dashboard-like object on the page, and
 * it made a supporting number look like the product. Here the figure is set
 * as display type with a segmented meter under it — the same information,
 * reading as a statistic on a poster rather than a widget on an admin screen.
 *
 * A score of zero is never rendered as "0 / 100". A giant nought beside
 * somebody's name reads as a verdict on their career rather than on the
 * evidence available, and it is the fastest way to lose them.
 */
export function ScorePanel({
  score,
  gap,
  label,
  gapLabel,
  incompleteTitle,
  incompleteBody,
  className,
  delay = 0,
}: {
  score: number;
  gap: number;
  label: string;
  gapLabel: string;
  incompleteTitle: string;
  incompleteBody: string;
  className?: string;
  delay?: number;
}) {
  if (score <= 0) {
    return (
      <Surface variant="raised" className={className} radius="sm" delay={delay}>
        <div className="flex h-full flex-col justify-center gap-2 p-5 sm:p-6">
          <Eyebrow tone="light">{label}</Eyebrow>
          <p className="text-[16px] font-bold leading-snug text-white">
            {incompleteTitle}
          </p>
          <p className="text-[12px] leading-relaxed text-white/55">
            {incompleteBody}
          </p>
        </div>
      </Surface>
    );
  }

  const segments = 20;
  const filled = Math.round((Math.min(100, Math.max(0, score)) / 100) * segments);

  return (
    <Surface variant="identity" className={className} radius="sm" delay={delay}>
      <div className="flex h-full flex-col justify-between gap-5 p-5 sm:p-6">
        <div>
          {/*
            Set solid, never counted up.

            A count-up starts at zero, and a giant "0" beside somebody's name
            — even for 300ms, even only when the tab is slow — reads as a
            verdict on their career rather than on the evidence available.
            The meter below carries the motion instead.
          */}
          <span className="num block text-[58px] font-black leading-[0.85] tracking-[-0.05em] text-white sm:text-[68px]">
            {score}
          </span>
          <p className="mt-3 max-w-[10ch] text-[11px] font-bold uppercase leading-[1.35] tracking-[0.16em] text-white/70 rtl:tracking-normal">
            {label}
          </p>
        </div>

        <div>
          {/* Segmented meter. Reads as a measurement, not as a progress bar. */}
          <div className="flex gap-[3px]" aria-hidden="true">
            {Array.from({ length: segments }, (_, index) => (
              <span
                key={index}
                className="sr-seg h-6 flex-1 rounded-[2px]"
                style={{
                  backgroundColor:
                    index < filled ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.18)",
                  animationDelay: `${delay + 0.3 + index * 0.018}s`,
                }}
              />
            ))}
          </div>

          {gap > 0 && (
            <p className="mt-3 text-[12px] font-semibold text-white/80">
              <span className="num">+{gap}</span>{" "}
              <span className="font-medium text-white/55">{gapLabel}</span>
            </p>
          )}
        </div>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Career domains — the identity stack                                        */
/* -------------------------------------------------------------------------- */

/**
 * Their domains, set as a stack of large words.
 *
 * This is the tile that most often makes someone stop, because it is their
 * own career named back to them in four words with nothing else on the card.
 * The words come from the theme detector, which matched their own vocabulary
 * — no domain appears here that their evidence did not produce.
 */
export function DomainStack({
  label,
  domains,
  theme,
  seed,
  className,
  delay = 0,
}: {
  label: string;
  domains: string[];
  theme: CareerVisualTheme;
  seed: string;
  className?: string;
  delay?: number;
}) {
  const longest = domains
    .slice(0, 3)
    .reduce((max, domain) => Math.max(max, domain.length), 0);

  return (
    <Surface variant="raised" className={className} delay={delay}>
      <div className="absolute inset-0 text-[color:var(--sr-accent)]" aria-hidden="true">
        <CareerGraphic style={theme.graphicStyle} seed={`${seed}-domains`} opacity={0.22} />
      </div>

      <div className="relative flex h-full flex-col justify-between gap-6 p-5 sm:p-7">
        <Eyebrow tone="light">{label}</Eyebrow>

        {/*
          Three at most, and balanced against their own length.

          A fourth domain is rarely load-bearing and a long one — "Government
          & public sector" — overran the card at display size. The type steps
          down when the words are long rather than the card growing to fit,
          because this tile's neighbours set its height.
        */}
        <ul className="min-h-0 space-y-0.5">
          {domains.slice(0, 3).map((domain, index) => (
            <li
              key={domain}
              className={`sr-item font-black uppercase leading-[1.12] tracking-[-0.015em] rtl:tracking-normal rtl:leading-[1.4] ${
                longest > 22
                  ? "text-[15px] sm:text-[18px]"
                  : longest > 14
                    ? "text-[17px] sm:text-[21px]"
                    : "text-[19px] sm:text-[25px]"
              }`}
              style={{
                color: index === 0 ? "var(--sr-accent)" : "rgba(255,255,255,0.82)",
                animationDelay: `${delay + 0.2 + index * 0.07}s`,
              }}
            >
              {domain}
            </li>
          ))}
        </ul>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Metric strip                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Three real counts, side by side.
 *
 * Modelled on the reference's icon strip: one horizontal card, hairline
 * dividers, no boxes. Every figure is a count of something in their own
 * record — never a score, never a projection.
 */
export function MetricStrip({
  metrics,
  className,
  delay = 0,
}: {
  metrics: Array<{ value: number; suffix?: string; label: string }>;
  className?: string;
  delay?: number;
}) {
  if (metrics.length === 0) return null;

  return (
    <Surface variant="tint" className={className} radius="sm" delay={delay}>
      <div className="flex h-full items-stretch">
        {metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={`flex flex-1 flex-col justify-center px-4 py-5 sm:px-6 ${
              index > 0 ? "border-s border-[color:var(--sr-ink)]/12" : ""
            }`}
          >
            {/*
              Set solid rather than counted up.

              A count-up renders a zero first, and "0 years of experience"
              beside a fifteen-year record is a false statement about the
              person — briefly, but on the one page where every figure is
              supposed to be checkable against their own profile. The card
              entrance carries the motion instead.
            */}
            <div className="num flex items-baseline gap-0.5 text-[30px] font-black leading-none tracking-[-0.04em] text-[color:var(--sr-ink)] sm:text-[38px]">
              {metric.value}
              {metric.suffix && (
                <span className="text-[20px] sm:text-[24px]">{metric.suffix}</span>
              )}
            </div>
            <p className="mt-2 text-[10px] font-bold uppercase leading-[1.3] tracking-[0.13em] text-[color:var(--sr-ink)]/50 rtl:tracking-normal">
              {metric.label}
            </p>
          </div>
        ))}
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* The one gap                                                                */
/* -------------------------------------------------------------------------- */

/**
 * One opportunity, stated once.
 *
 * The brief for this card was explicit and it is right: this is a showroom,
 * not an audit. Listing eight things that are wrong with somebody's profile
 * puts them on the defensive and sells nothing. One clear gap, then the
 * things that would close it — as titles only, because the recommendations
 * themselves are the work being sold and were never sent to the browser.
 */
export function GapPanel({
  label,
  statement,
  items,
  lockedLabel,
  className,
  delay = 0,
}: {
  label: string;
  statement: string;
  items: Array<{ id: string; label: string }>;
  lockedLabel: string;
  className?: string;
  delay?: number;
}) {
  return (
    <Surface variant="paper" className={className} delay={delay}>
      <div className="flex h-full flex-col gap-5 p-6 sm:p-7">
        <Eyebrow tone="accent" className="text-[color:var(--sr-primary)]">
          {label}
        </Eyebrow>

        <p className="text-[18px] font-bold leading-[1.32] tracking-[-0.018em] sm:text-[21px] rtl:tracking-normal rtl:leading-[1.55]">
          {statement}
        </p>

        {items.length > 0 && (
          <div className="mt-auto">
            <ul className="space-y-2">
              {items.slice(0, 3).map((item, index) => (
                <li
                  key={item.id}
                  className="sr-item flex items-baseline gap-3 border-t border-[color:var(--sr-ink)]/10 pt-2"
                  style={{ animationDelay: `${delay + 0.25 + index * 0.08}s` }}
                >
                  <span className="num text-[11px] font-bold text-[color:var(--sr-primary)]">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[13.5px] font-semibold leading-snug">
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-[color:var(--sr-ink)]/40">
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {lockedLabel}
            </p>
          </div>
        )}
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Before → after                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Highlights the words the rewrite introduced.
 *
 * Word-level and computed from the two strings rather than from a stored
 * diff, so what lights up is exactly what changed. No figure is ever
 * emphasised into existence: the rewriter cannot add one, so anything marked
 * here came from its fixed vocabulary or from the person's own sentence.
 */
function Emphasised({ text, against }: { text: string; against: string }) {
  const baseline = new Set(
    normalizeForMatch(against)
      .split(/[^a-z0-9؀-ۿ]+/)
      .filter(Boolean),
  );

  return (
    <>
      {text.split(/(\s+)/).map((token, index) => {
        if (!token.trim()) return token;
        const folded = normalizeForMatch(token).replace(/[^a-z0-9؀-ۿ]/g, "");
        const isNew = folded.length > 2 && !baseline.has(folded);

        return isNew ? (
          <mark
            key={index}
            className="rounded-[3px] px-0.5 font-bold"
            style={{
              backgroundColor: "var(--sr-accent)",
              color: "var(--sr-ink)",
            }}
          >
            {token}
          </mark>
        ) : (
          <span key={index}>{token}</span>
        );
      })}
    </>
  );
}

/**
 * The transformation, as a product change rather than a text diff.
 *
 * Two stacked panels — the current wording on a recessed dark plate, the
 * rewrite on cream — with the qualities the change actually buys named
 * underneath. The named qualities are fixed labels, not scores: an invented
 * "+38% clarity" would be the one unverifiable number on a page whose whole
 * claim is that every figure traces to evidence.
 */
export function TransformPanel({
  label,
  beforeLabel,
  afterLabel,
  before,
  after,
  qualities,
  moreLabel,
  isRtl,
  className,
  delay = 0,
}: {
  label: string;
  beforeLabel: string;
  afterLabel: string;
  before: string;
  after: string;
  qualities: string[];
  moreLabel: string | null;
  isRtl: boolean;
  className?: string;
  delay?: number;
}) {
  const Arrow = isRtl ? ArrowLeft : ArrowRight;

  return (
    <Surface variant="raised" className={className} delay={delay}>
      <div className="flex h-full flex-col gap-4 p-5 sm:p-7">
        <Eyebrow tone="light">{label}</Eyebrow>

        <div className="grid flex-1 gap-3 lg:grid-cols-[1fr_auto_1fr] lg:items-stretch lg:gap-4">
          <div className="rounded-[16px] bg-black/25 p-4">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/35 rtl:tracking-normal">
              {beforeLabel}
            </p>
            <p className="mt-2.5 text-[13px] leading-[1.6] text-white/45 line-through decoration-white/20">
              {before}
            </p>
          </div>

          <div className="flex items-center justify-center lg:px-1">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-white"
              style={{ backgroundColor: "var(--sr-primary)" }}
            >
              <Arrow className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div
            className="rounded-[16px] p-4"
            style={{ backgroundColor: "var(--sr-paper)", color: "var(--sr-ink)" }}
          >
            <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[color:var(--sr-ink)]/45 rtl:tracking-normal">
              {afterLabel}
            </p>
            <p className="mt-2.5 text-[13.5px] font-semibold leading-[1.6]">
              <Emphasised text={after} against={before} />
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {qualities.map((quality) => (
            <span
              key={quality}
              className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-white/50 rtl:tracking-normal"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--sr-accent)" }}
                aria-hidden="true"
              />
              {quality}
            </span>
          ))}

          {moreLabel && (
            <span className="ms-auto flex items-center gap-1.5 text-[11px] font-semibold text-white/35">
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {moreLabel}
            </span>
          )}
        </div>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Career story                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The line their roles already draw.
 *
 * Runs vertically in a narrow column and horizontally when it has the full
 * width — which happens when a profile produced no before/after to sit beside
 * it. A narrow tile stretched across twelve columns leaves a third of the
 * grid empty, and a page with a hole in it is the thing this composition
 * exists to avoid.
 */
export function StoryPanel({
  label,
  stages,
  destination,
  destinationLabel,
  horizontal = false,
  className,
  delay = 0,
}: {
  label: string;
  stages: Array<{ label: string; organization: string | null; dateText: string | null }>;
  destination: string | null;
  destinationLabel: string;
  horizontal?: boolean;
  className?: string;
  delay?: number;
}) {
  if (horizontal) {
    return (
      <Surface variant="paper" className={className} delay={delay}>
        <div className="flex h-full flex-col gap-5 p-5 sm:p-7">
          <Eyebrow>{label}</Eyebrow>

          <ol className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-0">
            {stages.map((stage, index) => (
              <li
                key={`${stage.label}-${index}`}
                className="relative flex-1 lg:pe-6"
              >
                <div className="mb-2.5 flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--sr-ink)]/30"
                    aria-hidden="true"
                  />
                  <span
                    className="hidden h-px flex-1 bg-[color:var(--sr-ink)]/15 lg:block"
                    aria-hidden="true"
                  />
                </div>
                {stage.dateText && (
                  <p className="num text-[10.5px] font-bold uppercase tracking-[0.1em] text-[color:var(--sr-ink)]/35 rtl:tracking-normal">
                    {stage.dateText}
                  </p>
                )}
                <p className="text-[14px] font-bold leading-snug">{stage.label}</p>
                {stage.organization && (
                  <p className="text-[12px] text-[color:var(--sr-ink)]/50">
                    {stage.organization}
                  </p>
                )}
              </li>
            ))}

            {destination && (
              <li className="relative flex-1">
                <div className="mb-2.5 flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--sr-primary)" }}
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[color:var(--sr-primary)] rtl:tracking-normal">
                  {destinationLabel}
                </p>
                <p className="mt-1 text-[15px] font-black leading-snug tracking-[-0.015em] rtl:tracking-normal">
                  {destination}
                </p>
              </li>
            )}
          </ol>
        </div>
      </Surface>
    );
  }

  return (
    <Surface variant="paper" className={className} delay={delay}>
      <div className="flex h-full flex-col gap-5 p-5 sm:p-7">
        <Eyebrow>{label}</Eyebrow>

        <ol className="flex flex-1 flex-col justify-center">
          {stages.map((stage, index) => (
            <li key={`${stage.label}-${index}`} className="relative flex gap-3.5 pb-4 last:pb-0">
              <div className="relative flex w-2.5 shrink-0 justify-center">
                <span
                  className="absolute top-[7px] z-10 h-2 w-2 rounded-full bg-[color:var(--sr-ink)]/30"
                  aria-hidden="true"
                />
                <span
                  className="absolute top-[9px] h-full w-px bg-[color:var(--sr-ink)]/15"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                {stage.dateText && (
                  <p className="num text-[10.5px] font-bold uppercase tracking-[0.1em] text-[color:var(--sr-ink)]/35 rtl:tracking-normal">
                    {stage.dateText}
                  </p>
                )}
                <p className="text-[14px] font-bold leading-snug">{stage.label}</p>
                {stage.organization && (
                  <p className="truncate text-[12px] text-[color:var(--sr-ink)]/50">
                    {stage.organization}
                  </p>
                )}
              </div>
            </li>
          ))}

          {/*
            The proposal, marked as one. This is the single place a reader
            could mistake a recommendation for a fact about their past, and
            the shape of a timeline is exactly what would cause the mistake.
          */}
          {destination && (
            <li className="relative flex gap-3.5">
              <div className="relative flex w-2.5 shrink-0 justify-center">
                <span
                  className="absolute top-[7px] z-10 h-2 w-2 rounded-full"
                  style={{ backgroundColor: "var(--sr-primary)" }}
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[color:var(--sr-primary)] rtl:tracking-normal">
                  {destinationLabel}
                </p>
                <p className="mt-1 text-[15px] font-black leading-snug tracking-[-0.015em] rtl:tracking-normal">
                  {destination}
                </p>
              </div>
            </li>
          )}
        </ol>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Artifact product cards                                                     */
/* -------------------------------------------------------------------------- */

export type DeliverableState =
  | "preview"
  | "locked"
  | "purchased"
  | "in_progress"
  | "delivered";

/**
 * One of the three generated outputs, presented as a product.
 *
 * This is the conversion mechanism the brief is built around, and the reason
 * it works is that the card contains the person's *actual* artifact rather
 * than an icon representing the idea of one. The document is rendered at its
 * natural size and scaled down, so there is exactly one implementation of the
 * CV and the tile and the lightbox are two views of it.
 *
 * A scaled element still occupies its unscaled layout box, which is why the
 * inner wrapper is absolutely positioned inside a fixed-height clip and given
 * `100 / scale` width — without that, a 320px tile lays out 1,100px tall.
 */
export function ArtifactCard({
  label,
  title,
  state,
  stateLabel,
  price,
  ctaLabel,
  onOpen,
  scale,
  height,
  isRtl,
  surface,
  children,
  className,
  delay = 0,
  viewRef,
}: {
  label: string;
  title: string;
  state: DeliverableState;
  stateLabel: string;
  price: ReactNode | null;
  ctaLabel: string;
  onOpen: () => void;
  scale: number;
  height: number;
  isRtl: boolean;
  surface: "paper" | "raised" | "deep";
  children: ReactNode;
  className?: string;
  delay?: number;
  viewRef?: (node: HTMLElement | null) => void;
}) {
  const reduce = useReducedMotion();
  const onDark = surface !== "paper";

  return (
    <Surface
      variant={surface}
      className={className}
      interactive
      onClick={onOpen}
      label={`${title} — ${ctaLabel}`}
      delay={delay}
    >
      <div ref={viewRef} className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="min-w-0">
            <Eyebrow tone={onDark ? "light" : "dark"}>{label}</Eyebrow>
            <p
              className={`mt-1.5 text-[16px] font-black tracking-[-0.02em] rtl:tracking-normal ${
                onDark ? "text-white" : ""
              }`}
            >
              {title}
            </p>
          </div>

          <StatePill state={state} label={stateLabel} onDark={onDark} />
        </div>

        {/* ---- The artifact itself ---- */}
        <div
          className="relative mx-4 overflow-hidden rounded-[14px]"
          style={{ height }}
        >
          <motion.div
            className="absolute top-0"
            style={{
              width: `${100 / scale}%`,
              transform: `scale(${scale})`,
              transformOrigin: isRtl ? "top right" : "top left",
              [isRtl ? "right" : "left"]: 0,
            }}
            initial={false}
            whileHover={
              reduce
                ? undefined
                : {
                    // A paper tilt, not a lift. The document should feel like
                    // an object on a desk that you have just leaned over.
                    rotateX: 3,
                    rotateY: isRtl ? 2.5 : -2.5,
                    scale: scale * 1.015,
                  }
            }
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16"
            style={{
              backgroundImage: `linear-gradient(to top, ${
                surface === "paper"
                  ? "var(--sr-paper)"
                  : surface === "deep"
                    ? "#07080f"
                    : "var(--sr-ground-raised)"
              }, transparent)`,
            }}
          />
        </div>

        {/* ---- Price and action ---- */}
        <div className="flex items-center justify-between gap-3 p-5">
          <div className="num text-[17px] font-black tracking-[-0.02em]">
            {price}
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-bold transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 ${
              onDark ? "bg-white text-[color:var(--sr-ink)]" : "text-white"
            }`}
            style={onDark ? undefined : { backgroundColor: "var(--sr-primary)" }}
          >
            {ctaLabel}
            {isRtl ? (
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>
    </Surface>
  );
}

/**
 * Where this deliverable has got to.
 *
 * Turns the page from a landing page into something closer to an account:
 * after a purchase the same URL shows "purchased" and then "delivered"
 * rather than continuing to sell something already bought.
 */
function StatePill({
  state,
  label,
  onDark,
}: {
  state: DeliverableState;
  label: string;
  onDark: boolean;
}) {
  const isOwned = state === "purchased" || state === "in_progress" || state === "delivered";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] rtl:tracking-normal ${
        onDark ? "bg-white/10 text-white/70" : "bg-[color:var(--sr-ink)]/[0.07] text-[color:var(--sr-ink)]/55"
      }`}
    >
      {isOwned ? (
        <Check className="h-3 w-3 shrink-0" aria-hidden="true" style={{ color: "var(--sr-accent)" }} />
      ) : state === "locked" ? (
        <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      ) : null}
      {label}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Unlock panel — the entry product (priced in the database)                  */
/* -------------------------------------------------------------------------- */

/**
 * The entry purchase, sitting directly beside the CV it unlocks.
 *
 * What is being sold here is genuinely withheld rather than hidden: the
 * rewritten bullets, the full summary and the remaining roles were never
 * serialised into this page. The bars below are placeholders of a known
 * count, not blurred text, so there is nothing in the DOM to un-blur.
 *
 * No price is ever written in this component. It renders what the packages
 * table gave it, and when that is null it says "on request" instead of
 * inventing a figure.
 */
export function UnlockPanel({
  label,
  title,
  price,
  compareAt,
  lines,
  features,
  ctaLabel,
  onCta,
  pending,
  purchased,
  purchasedTitle,
  purchasedBody,
  className,
  delay = 0,
}: {
  label: string;
  title: string;
  price: ReactNode;
  compareAt: ReactNode | null;
  /** Real counts of what is withheld: {n} summary lines, {n} bullets, … */
  lines: Array<{ label: string; bars: number }>;
  features: string[];
  ctaLabel: string;
  onCta: () => void;
  pending: boolean;
  purchased: boolean;
  purchasedTitle: string;
  purchasedBody: string;
  className?: string;
  delay?: number;
}) {
  if (purchased) {
    return (
      <Surface variant="deep" className={className} delay={delay}>
        <div className="flex h-full flex-col justify-center gap-3 p-6 sm:p-8">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--sr-accent)" }}
          >
            <Check className="h-5 w-5 text-[color:var(--sr-ink)]" aria-hidden="true" />
          </span>
          <h3 className="text-[22px] font-black leading-tight tracking-[-0.02em] text-white rtl:tracking-normal">
            {purchasedTitle}
          </h3>
          <p className="text-[13.5px] leading-[1.65] text-white/60">{purchasedBody}</p>
        </div>
      </Surface>
    );
  }

  return (
    <Surface variant="deep" className={className} delay={delay}>
      <div className="flex h-full flex-col gap-5 p-6 sm:p-7">
        <div>
          <Eyebrow tone="light">{label}</Eyebrow>
          <h3 className="mt-2.5 text-[24px] font-black leading-[1.08] tracking-[-0.028em] text-white sm:text-[28px] rtl:tracking-normal">
            {title}
          </h3>
        </div>

        {/* ---- What is actually withheld ---- */}
        {lines.length > 0 && (
          <div className="space-y-3.5">
            {lines.map((line) => (
              <div key={line.label}>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/35 rtl:tracking-normal">
                  {line.label}
                </p>
                <div className="mt-1.5 space-y-1.5" aria-hidden="true">
                  {Array.from({ length: Math.min(3, line.bars) }, (_, index) => (
                    <div
                      key={index}
                      className="shimmer-bar h-[7px] rounded-full bg-white/10"
                      style={{
                        width: `${92 - index * 14}%`,
                        animationDelay: `${index * 0.25}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-auto">
          <div className="mb-4 flex items-baseline gap-2.5">
            <span className="num text-[34px] font-black leading-none tracking-[-0.04em] text-white">
              {price}
            </span>
            {compareAt && (
              <span className="num text-[15px] font-semibold text-white/35 line-through">
                {compareAt}
              </span>
            )}
          </div>

          {features.length > 0 && (
            <ul className="mb-5 grid gap-1.5 sm:grid-cols-2">
              {features.slice(0, 6).map((feature) => (
                <li
                  key={feature}
                  className="flex items-start gap-1.5 text-[12px] leading-snug text-white/70"
                >
                  <Check
                    className="mt-[3px] h-3 w-3 shrink-0"
                    style={{ color: "var(--sr-accent)" }}
                    aria-hidden="true"
                  />
                  {feature}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={onCta}
            disabled={pending}
            className="cta-glow w-full rounded-[14px] px-5 py-4 text-[15px] font-bold text-white transition active:scale-[0.99] disabled:opacity-50"
            style={{
              backgroundImage:
                "linear-gradient(135deg, var(--sr-primary), var(--sr-secondary))",
            }}
          >
            {pending ? "…" : ctaLabel}
          </button>
        </div>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Personal note                                                              */
/* -------------------------------------------------------------------------- */

export function NotePanel({
  label,
  body,
  signature,
  role,
  isArabic,
  className,
  delay = 0,
}: {
  label: string;
  body: string;
  signature: string;
  role: string;
  isArabic: boolean;
  className?: string;
  delay?: number;
}) {
  return (
    <Surface variant="tint" className={className} delay={delay}>
      <div className="flex h-full flex-col gap-4 p-6 sm:p-8">
        <Eyebrow>{label}</Eyebrow>

        <p
          className={`flex-1 text-[15px] leading-[1.8] text-[color:var(--sr-ink)]/85 sm:text-[16.5px] ${
            isArabic ? "" : "font-serif"
          }`}
        >
          {body}
        </p>

        <div>
          <p className="text-[13.5px] font-black tracking-[-0.01em] rtl:tracking-normal">
            {signature}
          </p>
          <p className="text-[11.5px] text-[color:var(--sr-ink)]/45">{role}</p>
        </div>
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Service cards                                                              */
/* -------------------------------------------------------------------------- */

/**
 * A purchasable service, shown as a small product card.
 *
 * Kept visually quieter than the artifact cards above it on purpose. The
 * artifacts are what sell; these are how you buy. Turning them into another
 * row of poster tiles would make the page read as a pricing page, which is
 * the thing it must not become until the reader has already wanted something.
 */
export function ServiceCard({
  name,
  description,
  price,
  ctaLabel,
  onCta,
  owned,
  ownedLabel,
  pending,
  className,
  delay = 0,
}: {
  name: string;
  description: string;
  price: ReactNode;
  ctaLabel: string;
  onCta: () => void;
  owned: boolean;
  ownedLabel: string;
  pending: boolean;
  className?: string;
  delay?: number;
}) {
  return (
    <Surface variant="raised" className={className} radius="sm" delay={delay}>
      <div className="flex h-full flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[15px] font-black leading-snug tracking-[-0.015em] text-white rtl:tracking-normal">
            {name}
          </p>
          <span className="num shrink-0 text-[14px] font-black text-white/80">
            {price}
          </span>
        </div>

        <p className="flex-1 text-[12.5px] leading-relaxed text-white/50">
          {description}
        </p>

        {owned ? (
          <span
            className="inline-flex items-center gap-1.5 self-start rounded-full bg-white/10 px-3 py-1.5 text-[11.5px] font-bold text-white/70"
          >
            <Check className="h-3 w-3" style={{ color: "var(--sr-accent)" }} aria-hidden="true" />
            {ownedLabel}
          </span>
        ) : (
          <button
            type="button"
            onClick={onCta}
            disabled={pending}
            className="w-full rounded-[12px] border border-white/15 px-4 py-2.5 text-[12.5px] font-bold text-white transition hover:border-white/35 hover:bg-white/[0.06] disabled:opacity-50"
          >
            {pending ? "…" : ctaLabel}
          </button>
        )}
      </div>
    </Surface>
  );
}

/* -------------------------------------------------------------------------- */
/* Closing card                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The last card on the page — the campaign close.
 *
 * The reference ends on a full-bleed brand card, and the equivalent here is
 * the three outputs named as one thing. It carries the person's own career
 * graphic rather than a logo, because the brand being sold on this page is
 * theirs.
 */
export function ClosingCard({
  eyebrow,
  title,
  items,
  body,
  price,
  ctaLabel,
  onCta,
  pending,
  theme,
  seed,
  className,
  delay = 0,
  viewRef,
}: {
  eyebrow: string;
  title: string;
  items: string[];
  body: string;
  price: ReactNode | null;
  ctaLabel: string;
  onCta: () => void;
  pending: boolean;
  theme: CareerVisualTheme;
  seed: string;
  className?: string;
  delay?: number;
  viewRef?: (node: HTMLElement | null) => void;
}) {
  return (
    <Surface variant="deep" className={className} delay={delay}>
      <div className="absolute inset-0 text-[color:var(--sr-primary)]" aria-hidden="true">
        <CareerGraphic style={theme.graphicStyle} seed={`${seed}-close`} opacity={0.4} />
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(60% 90% at 100% 100%, color-mix(in srgb, var(--sr-primary) 45%, transparent), transparent 70%)",
        }}
      />

      <div
        ref={viewRef}
        className="relative flex h-full flex-col justify-between gap-8 p-7 sm:p-10"
      >
        <div>
          <Eyebrow tone="light">{eyebrow}</Eyebrow>
          <h2 className="mt-3 max-w-[14ch] text-[30px] font-black leading-[1.02] tracking-[-0.035em] text-white sm:text-[42px] rtl:tracking-normal rtl:leading-[1.25]">
            {title}
          </h2>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {items.map((item, index) => (
                <span key={item} className="flex items-center gap-3">
                  {index > 0 && (
                    <span className="text-[18px] font-light text-white/30" aria-hidden="true">
                      +
                    </span>
                  )}
                  <span className="text-[15px] font-black uppercase tracking-[0.06em] text-white sm:text-[18px] rtl:tracking-normal">
                    {item}
                  </span>
                </span>
              ))}
            </div>
            <p className="mt-3 max-w-[34ch] text-[13.5px] leading-relaxed text-white/55">
              {body}
            </p>
          </div>

          <div className="flex items-center gap-4">
            {price && (
              <span className="num text-[22px] font-black text-white">{price}</span>
            )}
            <button
              type="button"
              onClick={onCta}
              disabled={pending}
              className="cta-glow rounded-full bg-white px-6 py-3.5 text-[14px] font-bold text-[color:var(--sr-ink)] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-50"
            >
              {pending ? "…" : ctaLabel}
            </button>
          </div>
        </div>
      </div>
    </Surface>
  );
}
