import { afterEach, describe, expect, it } from "vitest";

import { getAppUrl, getBasePath, getOrigin, reportUrl } from "./appUrl";

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

function setEnv(values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("base path", () => {
  it("is empty when unset or root", () => {
    setEnv({ NEXT_PUBLIC_BASE_PATH: undefined });
    expect(getBasePath()).toBe("");
    setEnv({ NEXT_PUBLIC_BASE_PATH: "/" });
    expect(getBasePath()).toBe("");
  });

  it("normalises whatever form it is written in", () => {
    for (const raw of ["cv-intelligence", "/cv-intelligence", "/cv-intelligence/"]) {
      setEnv({ NEXT_PUBLIC_BASE_PATH: raw });
      expect(getBasePath()).toBe("/cv-intelligence");
    }
  });
});

describe("origin", () => {
  it("prefers the configured URL and strips a trailing slash", () => {
    setEnv({ NEXT_PUBLIC_APP_URL: "https://turkialmalki.com/" });
    expect(getOrigin()).toBe("https://turkialmalki.com");
  });

  it("falls back to the Vercel host", () => {
    setEnv({
      NEXT_PUBLIC_APP_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: "cv.vercel.app",
    });
    expect(getOrigin()).toBe("https://cv.vercel.app");
  });
});

describe("app URL", () => {
  it("appends the base path", () => {
    setEnv({
      NEXT_PUBLIC_APP_URL: "https://turkialmalki.com",
      NEXT_PUBLIC_BASE_PATH: "cv-intelligence",
    });
    expect(getAppUrl()).toBe("https://turkialmalki.com/cv-intelligence");
  });

  it("does not append it twice when the configured URL already has it", () => {
    // Copying the address bar into NEXT_PUBLIC_APP_URL is the obvious mistake
    // to make, and doubling the prefix would break every emailed link.
    setEnv({
      NEXT_PUBLIC_APP_URL: "https://turkialmalki.com/cv-intelligence",
      NEXT_PUBLIC_BASE_PATH: "cv-intelligence",
    });
    expect(getAppUrl()).toBe("https://turkialmalki.com/cv-intelligence");
  });

  it("builds a report link that includes the mount point", () => {
    setEnv({
      NEXT_PUBLIC_APP_URL: "https://turkialmalki.com",
      NEXT_PUBLIC_BASE_PATH: "cv-intelligence",
    });
    expect(reportUrl("abc23456789xyzab")).toBe(
      "https://turkialmalki.com/cv-intelligence/r/abc23456789xyzab",
    );
  });
});
