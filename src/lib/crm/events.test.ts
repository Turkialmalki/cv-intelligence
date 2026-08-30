import { describe, expect, it } from "vitest";

import {
  CLIENT_REPORTABLE_EVENTS,
  REPORT_EVENT_TYPES,
  reportEventRequestSchema,
} from "./events";

/**
 * The beacon endpoint is publicly reachable with only a report token, so
 * these guardrails are the difference between an analytics feature and an
 * open write into the database.
 */
describe("report event contract", () => {
  it("accepts a well-formed event", () => {
    const parsed = reportEventRequestSchema.safeParse({
      type: "pricing_viewed",
      sessionId: "abcdefghij",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an event type outside the closed set", () => {
    const parsed = reportEventRequestSchema.safeParse({
      type: "arbitrary_event",
      sessionId: "abcdefghij",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects free-form metadata", () => {
    const parsed = reportEventRequestSchema.safeParse({
      type: "section_viewed",
      sessionId: "abcdefghij",
      metadata: { section: "pricing", injected: "x".repeat(10_000) },
    });
    expect(parsed.success).toBe(false);
  });

  it("bounds the metadata it does accept", () => {
    const parsed = reportEventRequestSchema.safeParse({
      type: "section_viewed",
      sessionId: "abcdefghij",
      metadata: { section: "x".repeat(200) },
    });
    expect(parsed.success).toBe(false);
  });

  it("requires a plausible session id", () => {
    expect(
      reportEventRequestSchema.safeParse({ type: "report_opened", sessionId: "" })
        .success,
    ).toBe(false);
  });

  it("never lets a browser assert a fact it cannot observe", () => {
    // These are written server-side only: a client claiming "payment
    // completed" would otherwise mark a lead converted for free.
    for (const serverOnly of [
      "report_created",
      "report_sent",
      "checkout_started",
      "payment_completed",
      "upsell_purchased",
    ] as const) {
      expect(CLIENT_REPORTABLE_EVENTS.has(serverOnly)).toBe(false);
    }
  });

  it("only allows client events that are also valid event types", () => {
    for (const type of CLIENT_REPORTABLE_EVENTS) {
      expect(REPORT_EVENT_TYPES).toContain(type);
    }
  });
});
