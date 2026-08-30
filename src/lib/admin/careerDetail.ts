import "server-only";

import { computeConversionScore, deriveFunnelStage } from "../career/conversion";
import type { CareerEventType } from "../career/events";
import { previewUrlFor } from "../career/previewUrl";
import {
  getLatestPreviewForLead,
  leadHasPaidOrder,
  listCareerEvents,
  type CareerPreviewRecord,
} from "../career/repository";
import type { LeadConversionScore, FunnelStage } from "../career/conversion";
import { getServicePackages } from "../packages";
import type { ServicePackage } from "../packages/client";

/**
 * One career lead, end to end, for the detail page.
 *
 * Returns null when the lead has no preview, which is the normal state for
 * every lead that came through the CV flow — the panel simply does not render
 * for those, rather than showing an empty shell.
 */

export interface CareerLeadDetail {
  preview: CareerPreviewRecord;
  previewUrl: string;
  events: Array<{ type: CareerEventType; createdAt: string; sessionId: string | null }>;
  conversion: LeadConversionScore;
  stage: FunnelStage;
  primaryPackage: ServicePackage | null;
  secondaryPackage: ServicePackage | null;
  hasPaidOrder: boolean;
}

export async function getCareerLeadDetail(
  leadId: string,
): Promise<CareerLeadDetail | null> {
  const preview = await getLatestPreviewForLead(leadId);
  if (!preview) return null;

  const [events, hasPaidOrder, packages] = await Promise.all([
    listCareerEvents(preview.id),
    leadHasPaidOrder(leadId),
    getServicePackages({ includeUpsells: true }),
  ]);

  const conversion =
    preview.profile && preview.analysis && preview.offer
      ? computeConversionScore({
          profile: preview.profile,
          analysis: preview.analysis,
          offer: preview.offer,
          source: preview.source,
          events,
          hasPaidOrder,
        })
      : {
          score: 0,
          band: "cold" as const,
          reasons: [],
          version: "conversion-1.0.0",
        };

  const stage = deriveFunnelStage({
    previewStatus: preview.status,
    sentAt: preview.sentAt,
    events,
    conversionBand: conversion.band,
    hasPaidOrder,
    isLost: false,
  });

  return {
    preview,
    previewUrl: previewUrlFor(preview),
    events: events.map((event) => ({
      type: event.type,
      createdAt: event.createdAt,
      sessionId: event.sessionId,
    })),
    conversion,
    stage,
    primaryPackage:
      packages.find((entry) => entry.id === preview.offer?.primaryOffer) ?? null,
    secondaryPackage:
      packages.find((entry) => entry.id === preview.offer?.secondaryOffer) ?? null,
    hasPaidOrder,
  };
}
