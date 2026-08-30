"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";

import type { CareerActionResult } from "@/app/admin/career-actions";
import { CVPreview } from "@/components/career/artifacts/CVPreview";
import { LinkedInPreview } from "@/components/career/artifacts/LinkedInPreview";
import { PortfolioPreview } from "@/components/career/artifacts/PortfolioPreview";
import type { CareerArtifacts } from "@/lib/career/artifacts";
import { buildVisualTheme, themeVars } from "@/lib/career/visualTheme";
import { classifyLine } from "@/lib/career/sources/classify";
import type { CareerLeadDetail } from "@/lib/admin/careerDetail";
import { CAREER_EVENT_LABELS } from "@/lib/career/events";
import { FUNNEL_LABELS } from "@/lib/career/conversion";
import { EVIDENCE_LABELS } from "@/lib/career/profile";

import { ActionButton, ActionMessage, Panel } from "./primitives";

/**
 * The career preview, on the lead's own page.
 *
 * Ordered by how often the operator needs it: the message they are about to
 * send is first and at the top, because copying it is the action that happens
 * every time. Diagnostics — the quality report, the evidence, the score
 * breakdown — sit below, where they are available when something looks wrong
 * and out of the way when it does not.
 */

export function CareerLeadPanel({
  leadId,
  detail,
  artifacts,
  actions,
}: {
  leadId: string;
  detail: CareerLeadDetail;
  /** Null when the preview has no usable profile yet. */
  artifacts: CareerArtifacts | null;
  actions: {
    regenerate: (formData: FormData) => Promise<CareerActionResult>;
    markSent: () => Promise<CareerActionResult>;
    approve: () => Promise<CareerActionResult>;
    setRevoked: (revoked: boolean) => Promise<CareerActionResult>;
    archive: () => Promise<CareerActionResult>;
    deletePreview: () => Promise<CareerActionResult>;
    setProfileImage: (formData: FormData) => Promise<CareerActionResult>;
    removeProfileImage: () => Promise<CareerActionResult>;
  };
}) {
  const { preview, previewUrl, conversion, stage, events } = detail;
  const blocking =
    preview.quality?.issues.filter((issue) => issue.severity === "blocking") ?? [];
  const warnings =
    preview.quality?.issues.filter((issue) => issue.severity === "warning") ?? [];

  return (
    <div className="space-y-5">
      {artifacts && <DeliverablesPanel artifacts={artifacts} />}
      {/* ---------------------------------------------------------------- */}
      {/* Status and the two normal actions                                */}
      {/* ---------------------------------------------------------------- */}
      <Panel
        title="Career preview"
        action={
          <div className="flex items-center gap-2">
            <span className="num rounded-lg border border-ink-200 bg-ink-50 px-2 py-1 text-[12px] font-semibold text-ink-700">
              {conversion.score} · {conversion.band.toUpperCase()}
            </span>
            <span className="rounded-lg border border-accent-200 bg-accent-50 px-2 py-1 text-[12px] font-semibold text-accent-800">
              {FUNNEL_LABELS[stage].en}
            </span>
          </div>
        }
      >
        {preview.status === "needs_review" && (
          <div className="mb-4 rounded-xl border border-signal-medium/40 bg-signal-medium/5 p-4">
            <p className="flex items-center gap-2 text-[13px] font-bold text-signal-medium">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Held for review — not visible to them yet
            </p>
            <ul className="mt-2.5 space-y-1.5">
              {blocking.map((issue) => (
                <li key={issue.code} className="text-[13px] leading-relaxed text-ink-700">
                  {issue.message}
                  {issue.detail && (
                    <span className="text-ink-400"> ({issue.detail})</span>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-500">
              Fix it by pasting more profile text and regenerating, or publish
              it anyway if you have checked the flagged claim yourself.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={previewUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary !min-h-[38px] !px-3.5 !text-[13px]"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Open preview
          </a>

          <ActionButton
            label={preview.sentAt ? "Mark sent again" : "Mark sent"}
            onRun={actions.markSent}
          />

          {preview.status === "needs_review" && (
            <ActionButton
              label="Publish anyway"
              onRun={actions.approve}
              confirm="Publish this preview even though a check failed?"
            />
          )}
        </div>

        <dl className="mt-5 grid gap-x-6 gap-y-3 border-t border-ink-200/70 pt-4 text-[13px] sm:grid-cols-3">
          <Fact label="Presence" value={`${preview.presenceScore ?? "—"}/100`} />
          <Fact label="Views" value={String(preview.viewCount)} />
          <Fact
            label="Sent"
            value={preview.sentAt ? formatDate(preview.sentAt) : "Not yet"}
          />
          <Fact label="Source" value={preview.sourceDetail ?? preview.source} />
          <Fact
            label="AI"
            value={
              preview.aiProvider === "none"
                ? "Deterministic (no cost)"
                : `${preview.aiModel ?? preview.aiProvider} · $${preview.estimatedAiCost.toFixed(4)}`
            }
          />
          <Fact
            label="Generated in"
            value={
              preview.processingMs !== null
                ? `${(preview.processingMs / 1000).toFixed(1)}s`
                : "—"
            }
          />
        </dl>
      </Panel>

      {/* ---------------------------------------------------------------- */}
      {/* The message                                                      */}
      {/* ---------------------------------------------------------------- */}
      {preview.outreach && (
        <Panel title="Outreach">
          <div className="space-y-4">
            {preview.outreach.messages.map((message) => (
              <MessageBlock
                key={message.channel}
                label={message.label}
                body={message.body}
                bodyAr={message.bodyAr}
                length={message.length}
                limit={message.channel === "linkedin_connect" ? 300 : null}
              />
            ))}

            {preview.outreach.followUp && (
              <MessageBlock
                label={preview.outreach.followUp.label}
                body={preview.outreach.followUp.body}
                bodyAr={preview.outreach.followUp.bodyAr}
                length={preview.outreach.followUp.length}
                limit={null}
                muted
              />
            )}
          </div>
        </Panel>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Recommendation                                                   */}
      {/* ---------------------------------------------------------------- */}
      {preview.offer && (
        <Panel title="Recommended offer">
          <p className="text-[15px] font-bold text-ink-900">
            {detail.primaryPackage?.name ?? preview.offer.primaryOffer ?? "Nothing to sell"}
            <span className="num ms-2 text-[13px] font-semibold text-ink-400">
              {Math.round(preview.offer.confidence * 100)}% confidence
            </span>
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-600">
            {preview.offer.reason}
          </p>
          {detail.secondaryPackage && (
            <p className="mt-3 text-[13px] text-ink-500">
              Secondary: {detail.secondaryPackage.name}
            </p>
          )}
          <ul className="mt-4 space-y-1 border-t border-ink-200/70 pt-3 text-[12px] text-ink-400">
            {preview.offer.rationale.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Panel>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Conversion score breakdown                                       */}
      {/* ---------------------------------------------------------------- */}
      <Panel title="Why this score">
        <ul className="space-y-1.5">
          {conversion.reasons.map((reason) => (
            <li
              key={reason.key}
              className="flex items-baseline justify-between gap-3 text-[13px]"
            >
              <span className="text-ink-600">{reason.label}</span>
              <span
                className={`num shrink-0 font-bold ${
                  reason.points >= 0 ? "text-ink-900" : "text-signal-critical"
                }`}
              >
                {reason.points > 0 ? "+" : ""}
                {reason.points}
              </span>
            </li>
          ))}
        </ul>
      </Panel>

      {preview.profile && <ParsedSourcePanel profile={preview.profile} />}

      {/* ---------------------------------------------------------------- */}
      {/* Evidence and provenance                                          */}
      {/* ---------------------------------------------------------------- */}
      {preview.profile && (
        <Panel title="Evidence">
          <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
            <Fact
              label="Name"
              value={`${preview.profile.identity.name ?? "—"}${
                preview.profile.identity.nameConfirmed ? "" : " (unconfirmed)"
              }`}
            />
            <Fact
              label="Current title"
              value={preview.profile.identity.currentTitle ?? "—"}
            />
            <Fact
              label="Roles"
              value={String(preview.profile.experience.length)}
            />
            <Fact
              label="Quantified achievements"
              value={String(preview.profile.achievements.length)}
            />
            <Fact
              label="Years (inferred)"
              value={String(preview.profile.inferred.yearsExperience ?? "—")}
            />
            <Fact
              label="Seniority (from titles)"
              value={preview.profile.inferred.seniority}
            />
          </dl>

          <div className="mt-4 border-t border-ink-200/70 pt-3">
            <p className="eyebrow mb-2">Provenance</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                ...new Set(
                  preview.profile.provenance.map((entry) => entry.source),
                ),
              ].map((source) => (
                <span
                  key={source}
                  className="rounded-lg bg-ink-50 px-2 py-1 text-[12px] font-semibold text-ink-600"
                >
                  {EVIDENCE_LABELS[source].en}
                </span>
              ))}
            </div>
          </div>

          {preview.quality && (
            <div className="mt-4 border-t border-ink-200/70 pt-3">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink-700">
                <ShieldCheck
                  className="h-4 w-4 text-signal-positive"
                  aria-hidden="true"
                />
                {preview.quality.passed.length} checks passed
              </p>
              {warnings.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {warnings.map((issue) => (
                    <li key={issue.code} className="text-[12px] leading-relaxed text-ink-500">
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Panel>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Events                                                           */}
      {/* ---------------------------------------------------------------- */}
      <Panel title="Activity">
        {events.length === 0 ? (
          <p className="text-[13px] text-ink-400">Nothing recorded yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {[...events].reverse().map((event, index) => (
              <li
                key={`${event.type}-${event.createdAt}-${index}`}
                className="flex items-baseline justify-between gap-3 text-[13px]"
              >
                <span className="text-ink-700">
                  {CAREER_EVENT_LABELS[event.type]?.en ?? event.type}
                </span>
                <span className="shrink-0 text-[12px] text-ink-400">
                  {formatDate(event.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ---------------------------------------------------------------- */}
      {/* Photograph                                                        */}
      {/* ---------------------------------------------------------------- */}
      <ProfileImagePanel
        imageUrl={artifacts?.linkedin.profileImageUrl ?? null}
        name={artifacts?.linkedin.name ?? null}
        onSet={actions.setProfileImage}
        onRemove={actions.removeProfileImage}
      />

      {/* ---------------------------------------------------------------- */}
      {/* Regeneration and lifecycle                                       */}
      {/* ---------------------------------------------------------------- */}
      <Panel title="Regenerate">
        <RegenerateForm leadId={leadId} onRegenerate={actions.regenerate} />

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-ink-200/70 pt-4">
          <ActionButton
            label={preview.revoked ? "Restore link" : "Revoke link"}
            onRun={() => actions.setRevoked(!preview.revoked)}
            confirm={
              preview.revoked
                ? undefined
                : "Revoke this link? Anyone who already has it will see an explanation instead of the preview."
            }
          />
          <ActionButton
            label="Archive"
            onRun={actions.archive}
            confirm="Archive this preview? It disappears from the dashboard and the link stops working."
          />
          <ActionButton
            label="Delete permanently"
            variant="ghost"
            onRun={actions.deletePreview}
            confirm="Permanently delete this preview and all of its engagement data? This cannot be undone."
          />
        </div>
      </Panel>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pieces                                                                     */
/* -------------------------------------------------------------------------- */

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-400">
        {label}
      </dt>
      <dd className="mt-0.5 text-ink-800">{value}</dd>
    </div>
  );
}

/**
 * A copyable message.
 *
 * Both languages are kept side by side rather than behind the admin's locale
 * toggle: the operator picks the language per prospect, and having to change
 * a global setting to copy an Arabic message is exactly the kind of friction
 * that adds a minute to every lead.
 */
function MessageBlock({
  label,
  body,
  bodyAr,
  length,
  limit,
  muted,
}: {
  label: string;
  body: string;
  bodyAr: string;
  length: number;
  limit: number | null;
  muted?: boolean;
}) {
  const [language, setLanguage] = useState<"en" | "ar">("en");
  const [copied, setCopied] = useState(false);

  const text = language === "ar" ? bodyAr : body;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused; the text is selectable.
    }
  };

  return (
    <div className={muted ? "opacity-80" : undefined}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-bold text-ink-900">{label}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLanguage(language === "en" ? "ar" : "en")}
            className="rounded-lg px-2 py-1 text-[12px] font-semibold text-ink-500 transition hover:bg-ink-50 hover:text-ink-900"
          >
            {language === "en" ? "العربية" : "English"}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-700 transition hover:bg-ink-50"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-signal-positive" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <pre
        dir={language === "ar" ? "rtl" : "ltr"}
        className="card-quiet whitespace-pre-wrap p-3.5 font-sans text-[13px] leading-relaxed text-ink-800"
      >
        {text}
      </pre>

      {limit !== null && (
        <p
          className={`mt-1 text-[12px] ${
            length > limit ? "text-signal-critical" : "text-ink-400"
          }`}
        >
          {length} / {limit} characters
        </p>
      )}
    </div>
  );
}

function RegenerateForm({
  leadId,
  onRegenerate,
}: {
  leadId: string;
  onRegenerate: (formData: FormData) => Promise<CareerActionResult>;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CareerActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);
    try {
      setState(await onRegenerate(new FormData(event.currentTarget)));
    } catch {
      setState({ ok: false, message: "Something went wrong." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <label className="block">
        <span className="text-[13px] font-semibold text-ink-700">
          Profile text
        </span>
        <textarea
          name="profileText"
          rows={5}
          placeholder="Paste the LinkedIn profile here to rebuild the preview from richer source material."
          className="field mt-1.5 !py-2.5 !text-[13px]"
        />
        <span className="mt-1 block text-[12px] text-ink-400">
          The preview URL stays the same, so a link you have already sent keeps
          working.
        </span>
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select
          name="locale"
          defaultValue="en"
          className="field !w-auto !py-2 !text-[13px]"
          aria-label="Preview language"
        >
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
        <button type="submit" disabled={pending} className="btn-secondary !min-h-[38px] !px-3.5 !text-[13px]">
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Regenerating…
            </>
          ) : (
            "Regenerate preview"
          )}
        </button>
      </div>

      {state?.steps && state.steps.length > 0 && (
        <ul className="mt-4 space-y-1">
          {state.steps.map((step) => (
            <li key={`${leadId}-${step.id}`} className="flex items-start gap-2 text-[12px]">
              {step.status === "done" ? (
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal-positive" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal-high" aria-hidden="true" />
              )}
              <span className="text-ink-600">
                {step.label}
                {step.detail && <span className="text-ink-400"> — {step.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <ActionMessage state={state} />
    </form>
  );
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}


/**
 * What the prospect is being shown.
 *
 * The operator's most common question before sending is "is this actually any
 * good for this person", and the only honest way to answer it is to look at
 * the same artifacts the prospect will. Scaled down so all three fit on one
 * screen; the preview link is there for reading them at full size.
 *
 * `needsConfirmation` is deliberately here and nowhere else. It is the list of
 * things a finished CV needs that the source never supplied — and the whole
 * reason the product does not invent them is that a human is expected to ask.
 */
function DeliverablesPanel({ artifacts }: { artifacts: CareerArtifacts }) {
  /*
   * The same art direction the prospect will see.
   *
   * Rebuilt here rather than threaded through, because the operator preview
   * has to show what was actually sent — reviewing a differently-coloured
   * copy of somebody's page defeats the point of reviewing it.
   */
  const theme = buildVisualTheme({
    persona: artifacts.persona,
    careerThemes: artifacts.portfolio.roleWords,
    seed: artifacts.portfolio.name ?? artifacts.persona,
  });

  return (
    <Panel title="What they could receive">
      <div className="grid gap-6 lg:grid-cols-3" style={themeVars(theme)}>
        <ArtifactFrame label="CV — first page">
          <CVPreview cv={artifacts.cv} uiLocale="en" />
        </ArtifactFrame>

        <ArtifactFrame label="LinkedIn concept">
          <LinkedInPreview
            linkedin={artifacts.linkedin}
            hue={artifacts.portfolio.monogramHue}
            theme={theme}
            seed={artifacts.portfolio.name ?? artifacts.persona}
            imageUrl={artifacts.linkedin.profileImageUrl}
            uiLocale="en"
          />
        </ArtifactFrame>

        <ArtifactFrame label={`Personal page — ${artifacts.persona}`}>
          <PortfolioPreview
            portfolio={artifacts.portfolio}
            theme={theme}
            seed={artifacts.portfolio.name ?? artifacts.persona}
            imageUrl={artifacts.portfolio.profileImageUrl}
          />
        </ArtifactFrame>
      </div>

      {artifacts.cv.needsConfirmation.length > 0 && (
        <div className="mt-6 rounded-xl border border-signal-medium/30 bg-signal-medium/5 p-4">
          <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em] text-ink-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Needs confirmation before delivery
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-600">
            Not in the source, so not on the preview and not invented. Ask for
            these: {artifacts.cv.needsConfirmation.join(", ")}.
          </p>
        </div>
      )}
    </Panel>
  );
}

/**
 * Holds an artifact at a legible-but-small scale.
 *
 * `zoom` rather than `transform: scale` so the frame's height collapses with
 * the content instead of leaving the gap a scaled element reserves.
 */
function ArtifactFrame({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">
        {label}
      </p>
      <div className="overflow-hidden rounded-xl bg-canvas-100 p-3">
        <div
          className="origin-top"
          style={{ zoom: 0.62 } as React.CSSProperties}
        >
          {children}
        </div>
      </div>
    </div>
  );
}


/**
 * How each parsed field was classified. Operator-facing, collapsed by default.
 *
 * This exists because the expensive parser failures are silent ones. A
 * location read as a job title does not throw, does not fail a check, and
 * looks entirely plausible in a list of ready previews — it is only obvious
 * to the one person who must never see it. Showing the classification and
 * its confidence next to each field turns a five-minute forensic dig into a
 * glance, and it is where the operator should look first when a preview
 * reads oddly.
 *
 * Collapsed, and never rendered on the prospect's page.
 */
function ParsedSourcePanel({
  profile,
}: {
  profile: NonNullable<CareerLeadDetail["preview"]["profile"]>;
}) {
  const fields: Array<{ label: string; value: string | null }> = [
    { label: "Headline", value: profile.positioning.headline },
    { label: "Current title", value: profile.identity.currentTitle },
    { label: "Location", value: profile.identity.location },
    ...profile.experience.flatMap((role, index) => [
      { label: `Role ${index + 1} title`, value: role.title },
      { label: `Role ${index + 1} employer`, value: role.organization },
    ]),
  ].filter((field) => Boolean(field.value?.trim()));

  if (fields.length === 0) return null;

  const suspect = fields.filter((field) => {
    const kind = classifyLine(field.value ?? "").classification;
    return (
      field.label.includes("title") &&
      kind !== "job_title" &&
      kind !== "free_text"
    );
  }).length;

  return (
    <details className="rounded-xl border border-ink-200/70 bg-white">
      <summary className="cursor-pointer px-4 py-3 text-[13px] font-semibold text-ink-700">
        Developer details · parsed source
        {suspect > 0 && (
          <span className="ms-2 rounded-md bg-signal-medium/15 px-2 py-0.5 text-[11px] font-bold text-signal-high">
            {suspect} suspect {suspect === 1 ? "field" : "fields"}
          </span>
        )}
      </summary>

      <div className="border-t border-ink-200/70 px-4 py-3">
        <table className="w-full text-[12.5px]">
          <tbody>
            {fields.map((field, index) => {
              const result = classifyLine(field.value ?? "");
              const wrong =
                field.label.includes("title") &&
                result.classification !== "job_title" &&
                result.classification !== "free_text";

              return (
                <tr key={index} className="border-b border-ink-100 last:border-0">
                  <td className="py-1.5 pe-3 align-top text-ink-400">
                    {field.label}
                  </td>
                  <td className="py-1.5 pe-3 align-top font-medium text-ink-900">
                    {field.value}
                  </td>
                  <td className="py-1.5 align-top">
                    <span
                      className={
                        wrong
                          ? "font-bold text-signal-high"
                          : "text-ink-500"
                      }
                    >
                      {result.classification}
                    </span>
                    <span className="num ms-2 text-ink-400">
                      {result.confidence.toFixed(2)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/* -------------------------------------------------------------------------- */
/* Photograph                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Attaches the prospect's real photograph to their showroom.
 *
 * The poster card is the page's strongest recognition device and it only
 * works with a genuine image, which nothing in the pipeline can obtain on its
 * own. So it is an operator decision, made here, with the rule stated on the
 * form rather than buried in a comment: their real photograph or nothing.
 * The showroom renders an art-directed monogram when this is empty, and that
 * is a perfectly good page — a wrong face is not.
 */
function ProfileImagePanel({
  imageUrl,
  name,
  onSet,
  onRemove,
}: {
  imageUrl: string | null;
  name: string | null;
  onSet: (formData: FormData) => Promise<CareerActionResult>;
  onRemove: () => Promise<CareerActionResult>;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CareerActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState(null);
    try {
      setState(await onSet(new FormData(event.currentTarget)));
    } catch {
      setState({ ok: false, message: "Something went wrong." });
    } finally {
      setPending(false);
    }
  };

  return (
    <Panel title="Profile photograph">
      <div className="flex flex-wrap items-start gap-5">
        <div className="shrink-0">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={name ? `${name} — current preview photograph` : "Current preview photograph"}
              width={88}
              height={88}
              className="h-22 w-22 rounded-2xl object-cover ring-1 ring-ink-200"
              style={{ width: 88, height: 88, objectPosition: "50% 25%" }}
            />
          ) : (
            <div className="flex h-[88px] w-[88px] items-center justify-center rounded-2xl bg-ink-50 text-[11px] font-semibold text-ink-400 ring-1 ring-ink-200">
              Monogram
            </div>
          )}
        </div>

        <form onSubmit={submit} className="min-w-[280px] flex-1">
          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">Upload</span>
            <input
              type="file"
              name="file"
              accept="image/jpeg,image/png,image/webp"
              className="mt-1.5 block w-full text-[12.5px] text-ink-600 file:me-3 file:rounded-lg file:border-0 file:bg-ink-900 file:px-3 file:py-2 file:text-[12.5px] file:font-semibold file:text-white"
            />
          </label>

          <label className="mt-3 block">
            <span className="text-[13px] font-semibold text-ink-700">
              or image URL
            </span>
            <input
              type="url"
              name="imageUrl"
              placeholder="https://…"
              className="field mt-1.5 !py-2 !text-[13px]"
            />
          </label>

          <p className="mt-2 text-[12px] leading-relaxed text-ink-400">
            Their real photograph only — uploaded, supplied by them, or returned
            by a provider whose terms allow it. Never a stock portrait and never
            a generated face: this sits beside their real name on a page asking
            them for money. Leave it empty and the showroom draws a monogram.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={pending}
              className="btn-secondary !min-h-[38px] !px-3.5 !text-[13px]"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                "Attach photograph"
              )}
            </button>

            {imageUrl && (
              <ActionButton
                label="Remove"
                variant="ghost"
                onRun={onRemove}
                confirm="Remove the photograph? The showroom will fall back to a monogram."
              />
            )}
          </div>

          <ActionMessage state={state} />
        </form>
      </div>
    </Panel>
  );
}
