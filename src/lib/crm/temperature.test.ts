import { describe, expect, it } from "vitest";

import { computeTemperature } from "./temperature";

const at = (hoursAgo: number): string =>
  new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString();

describe("lead temperature", () => {
  it("is cold with no engagement at all", () => {
    const result = computeTemperature([]);
    expect(result.temperature).toBe("cold");
    expect(result.score).toBe(0);
    expect(result.openCount).toBe(0);
  });

  it("is still cold after a single open", () => {
    const result = computeTemperature([
      { type: "report_opened", createdAt: at(1) },
    ]);
    expect(result.score).toBe(1);
    expect(result.temperature).toBe("cold");
  });

  it("warms up once the report has been read more than once", () => {
    const result = computeTemperature([
      { type: "report_opened", createdAt: at(3) },
      { type: "report_return_visit", createdAt: at(2) },
      { type: "pricing_viewed", createdAt: at(2) },
    ]);
    expect(result.score).toBe(4);
    expect(result.temperature).toBe("warm");
  });

  it("treats a started checkout as the strongest single signal", () => {
    const result = computeTemperature([
      { type: "report_opened", createdAt: at(2) },
      { type: "pricing_viewed", createdAt: at(2) },
      { type: "checkout_started", createdAt: at(1) },
    ]);
    expect(result.score).toBe(7);
    expect(result.temperature).toBe("hot");
  });

  it("credits a return visit only when it is genuinely a day later", () => {
    const sameSession = computeTemperature([
      { type: "report_opened", createdAt: at(5) },
      { type: "report_return_visit", createdAt: at(4) },
    ]);
    expect(sameSession.reasons.some((r) => r.key === "returned")).toBe(false);

    const nextDay = computeTemperature([
      { type: "report_opened", createdAt: at(50) },
      { type: "report_return_visit", createdAt: at(2) },
    ]);
    expect(nextDay.reasons.some((r) => r.key === "returned")).toBe(true);
  });

  it("short-circuits to converted once an order is paid", () => {
    const result = computeTemperature(
      [{ type: "report_opened", createdAt: at(1) }],
      { hasPaidOrder: true },
    );
    expect(result.temperature).toBe("converted");
    expect(result.openCount).toBe(1);
  });

  it("explains every point it awards", () => {
    const result = computeTemperature([
      { type: "report_opened", createdAt: at(30) },
      { type: "report_return_visit", createdAt: at(1) },
      { type: "checkout_started", createdAt: at(1) },
    ]);
    const explained = result.reasons.reduce((sum, r) => sum + r.points, 0);
    expect(explained).toBe(result.score);
  });
});
