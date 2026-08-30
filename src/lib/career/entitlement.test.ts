import { describe, expect, it } from "vitest";

import { PACKAGE_IDS } from "../packages/ids";

import {
  EXPORT_FORMATS,
  exportGrantingPackageIds,
  grantsCvExport,
  isExportFormat,
} from "./entitlement";

/**
 * The free/paid boundary, tested as a decision rather than as a UI.
 *
 * The showroom renders the whole rebuilt CV for free and sells extraction, so
 * this function is the paywall. Everything else — the disabled selection, the
 * intercepted copy, the watermark — is conversion design that a determined
 * person defeats with devtools, exactly as intended. This is the part that has
 * to hold.
 */

describe("grantsCvExport", () => {
  it("refuses a lead with no orders at all", () => {
    expect(grantsCvExport([])).toBe(false);
  });

  it("grants on the entry product", () => {
    expect(grantsCvExport(["cv_unlock"])).toBe(true);
  });

  it("grants on a larger tier that contains the CV", () => {
    // Somebody who bought the full transformation must never be told to buy
    // the CV separately.
    expect(grantsCvExport(["full_transformation"])).toBe(true);
    expect(grantsCvExport(["career_presence"])).toBe(true);
  });

  it("refuses an analysis-only purchase", () => {
    // `intelligence_review` buys a reading of their positioning, not a rebuilt
    // document. This is the case most likely to be got wrong by widening the
    // set carelessly, so it is pinned.
    expect(grantsCvExport(["intelligence_review"])).toBe(false);
  });

  it("grants when a qualifying purchase sits among others", () => {
    expect(grantsCvExport(["intelligence_review", "cv_unlock"])).toBe(true);
  });

  it("refuses a package id it has never heard of", () => {
    // A renamed or spoofed package must fail closed.
    expect(grantsCvExport(["cv_unlock_free"])).toBe(false);
    expect(grantsCvExport([""])).toBe(false);
    expect(grantsCvExport(["CV_UNLOCK"])).toBe(false);
  });

  it("only ever names real packages", () => {
    // Guards against the granting set drifting out of sync with the catalogue
    // — an id removed from PACKAGE_IDS but left here would grant on a package
    // that no longer exists.
    for (const id of exportGrantingPackageIds()) {
      expect(PACKAGE_IDS).toContain(id);
    }
    expect(exportGrantingPackageIds().length).toBeGreaterThan(0);
  });
});

describe("isExportFormat", () => {
  it("accepts the supported formats", () => {
    for (const format of EXPORT_FORMATS) {
      expect(isExportFormat(format)).toBe(true);
    }
  });

  it("refuses anything else", () => {
    // The format reaches a Content-Type header and a filename, so an
    // unconstrained value is a header-injection and content-sniffing problem
    // rather than merely an unsupported feature.
    expect(isExportFormat("pdf")).toBe(false);
    expect(isExportFormat("../../etc/passwd")).toBe(false);
    expect(isExportFormat("txt\r\nX-Injected: 1")).toBe(false);
    expect(isExportFormat("")).toBe(false);
  });
});
