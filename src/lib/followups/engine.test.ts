import { describe, expect, it } from "vitest";

import { dueNow, planFollowUps, type FollowUpState } from "./engine";

const NOW = new Date("2026-03-10T12:00:00.000Z");
const daysAgo = (n: number): string =>
  new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

const base: FollowUpState = {
  doNotContact: false,
  reportSentAt: null,
  firstViewedAt: null,
  checkoutStartedAt: null,
  hasPaidOrder: false,
  deliveredAt: null,
  deliveredPackageId: null,
  existingKinds: [],
};

describe("follow-up planning", () => {
  it("plans nothing for a lead marked do-not-contact", () => {
    const planned = planFollowUps({
      ...base,
      doNotContact: true,
      reportSentAt: daysAgo(10),
    });
    expect(planned).toEqual([]);
  });

  it("chases an unopened report two days after it was sent", () => {
    const planned = planFollowUps({ ...base, reportSentAt: daysAgo(5) });
    expect(planned.map((p) => p.kind)).toEqual(["report_not_opened"]);
    expect(dueNow(planned, NOW)).toHaveLength(1);
  });

  it("does not chase an unopened report before the delay has elapsed", () => {
    const planned = planFollowUps({ ...base, reportSentAt: daysAgo(1) });
    expect(planned).toHaveLength(1);
    expect(dueNow(planned, NOW)).toHaveLength(0);
  });

  it("switches to the opened-no-purchase nudge once the report is read", () => {
    const planned = planFollowUps({
      ...base,
      reportSentAt: daysAgo(9),
      firstViewedAt: daysAgo(6),
    });
    expect(planned.map((p) => p.kind)).toEqual(["report_opened_no_purchase"]);
  });

  it("prioritises an abandoned checkout over a generic nudge", () => {
    const planned = planFollowUps({
      ...base,
      reportSentAt: daysAgo(9),
      firstViewedAt: daysAgo(6),
      checkoutStartedAt: daysAgo(3),
    });
    expect(planned[0]?.kind).toBe("checkout_abandoned");
  });

  it("never plans a kind that has already been sent", () => {
    const planned = planFollowUps({
      ...base,
      reportSentAt: daysAgo(9),
      existingKinds: ["report_not_opened"],
    });
    expect(planned).toEqual([]);
  });

  it("stops selling to a lead that has paid but not yet been delivered", () => {
    const planned = planFollowUps({
      ...base,
      reportSentAt: daysAgo(9),
      firstViewedAt: daysAgo(6),
      hasPaidOrder: true,
    });
    expect(planned).toEqual([]);
  });

  it("offers LinkedIn after a delivered CV transformation", () => {
    const planned = planFollowUps({
      ...base,
      hasPaidOrder: true,
      deliveredAt: daysAgo(4),
      deliveredPackageId: "full_transformation",
    });
    const kinds = planned.map((p) => p.kind);
    expect(kinds).toContain("linkedin_upsell");
    expect(kinds).not.toContain("portfolio_upsell");
  });

  it("offers a portfolio after a delivered career presence package", () => {
    const planned = planFollowUps({
      ...base,
      hasPaidOrder: true,
      deliveredAt: daysAgo(12),
      deliveredPackageId: "career_presence",
    });
    expect(planned.map((p) => p.kind)).toContain("portfolio_upsell");
  });
});
