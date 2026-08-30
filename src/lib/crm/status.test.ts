import { describe, expect, it } from "vitest";

import {
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  advanceStatus,
  isLeadStatus,
  statusGroup,
  statusRank,
} from "./status";

describe("lead status", () => {
  it("recognises only the statuses the database allows", () => {
    expect(isLeadStatus("report_viewed")).toBe(true);
    expect(isLeadStatus("REPORT_VIEWED")).toBe(false);
    expect(isLeadStatus("nonsense")).toBe(false);
  });

  it("labels every status in both languages", () => {
    for (const status of LEAD_STATUSES) {
      expect(LEAD_STATUS_LABELS[status].en.length).toBeGreaterThan(0);
      expect(LEAD_STATUS_LABELS[status].ar.length).toBeGreaterThan(0);
    }
  });

  it("orders the pipeline monotonically", () => {
    expect(statusRank("new")).toBeLessThan(statusRank("report_sent"));
    expect(statusRank("report_sent")).toBeLessThan(statusRank("paid"));
    expect(statusRank("paid")).toBeLessThan(statusRank("delivered"));
  });

  it("advances a lead forwards", () => {
    expect(advanceStatus("new", "report_ready")).toBe("report_ready");
  });

  it("never drags a lead backwards", () => {
    // A paying customer reopening their report must not become a prospect.
    expect(advanceStatus("paid", "report_viewed")).toBe("paid");
    expect(advanceStatus("delivered", "hot_lead")).toBe("delivered");
  });

  it("never revives a terminal lead", () => {
    expect(advanceStatus("lost", "hot_lead")).toBe("lost");
    expect(advanceStatus("closed", "paid")).toBe("closed");
  });

  it("groups statuses for the pipeline view", () => {
    expect(statusGroup("new")).toBe("prospect");
    expect(statusGroup("report_viewed")).toBe("engaged");
    expect(statusGroup("hot_lead")).toBe("engaged");
    expect(statusGroup("paid")).toBe("customer");
    expect(statusGroup("delivered")).toBe("customer");
    expect(statusGroup("lost")).toBe("closed");
  });
});
