import { describe, expect, it } from "vitest";

import { displayNameFromSlug, parseLinkedInProfile } from "./linkedin";

/**
 * Profile URL parsing.
 *
 * The bidi cases are the reason this file exists. LinkedIn embeds a
 * right-to-left mark in the slugs it generates for Arabic-script names, so a
 * large share of this product's actual leads arrive carrying an invisible
 * character that used to fail validation outright — the operator was told a
 * real profile "doesn't look like a LinkedIn profile URL".
 */

describe("bidi marks in profile slugs", () => {
  const withMark =
    "https://www.linkedin.com/in/ghaidaa-emam-ifrs-holder%E2%80%8F-788554295/";

  it("accepts a slug containing a right-to-left mark", () => {
    expect(parseLinkedInProfile(withMark)).not.toBeNull();
  });

  it("strips the mark from the identity", () => {
    expect(parseLinkedInProfile(withMark)?.slug).toBe(
      "ghaidaa-emam-ifrs-holder-788554295",
    );
  });

  it("resolves marked and unmarked forms to one identity, so leads de-duplicate", () => {
    const clean =
      "https://www.linkedin.com/in/ghaidaa-emam-ifrs-holder-788554295/";
    expect(parseLinkedInProfile(withMark)?.slug).toBe(
      parseLinkedInProfile(clean)?.slug,
    );
  });

  it("returns one canonical URL, free of the invisible mark", () => {
    // Normalised the same way the slug is: this function's existing contract
    // is a single comparable form per person, not a verbatim echo.
    expect(parseLinkedInProfile(withMark)?.url).toBe(
      "https://www.linkedin.com/in/ghaidaa-emam-ifrs-holder-788554295",
    );
  });

  it("handles other zero-width characters the same way", () => {
    const zwj = "https://www.linkedin.com/in/sara%E2%80%8Dalqahtani-12345";
    expect(parseLinkedInProfile(zwj)?.slug).toBe("saraalqahtani-12345");
  });
});

describe("ordinary profile URLs still parse", () => {
  const cases = [
    "https://www.linkedin.com/in/nouf-rashid-753615256",
    "linkedin.com/in/nouf-rashid-753615256",
    "https://linkedin.com/ar/in/nouf-rashid-753615256",
    "https://www.linkedin.com/in/nouf-rashid-753615256/?utm_source=share",
  ];

  for (const url of cases) {
    it(`parses ${url.slice(0, 46)}`, () => {
      expect(parseLinkedInProfile(url)?.slug).toBe("nouf-rashid-753615256");
    });
  }

  it("still refuses things that are not personal profiles", () => {
    expect(parseLinkedInProfile("https://www.linkedin.com/company/acme")).toBeNull();
    expect(parseLinkedInProfile("https://example.com/in/someone")).toBeNull();
    expect(parseLinkedInProfile("not a url")).toBeNull();
  });
});

describe("the name guessed from a slug", () => {
  it("drops professional credentials", () => {
    expect(displayNameFromSlug("ghaidaa-emam-ifrs-holder-788554295")).toBe(
      "Ghaidaa Emam",
    );
    expect(displayNameFromSlug("ahmed-al-otaibi-cma-acca-12345")).toBe(
      "Ahmed Al Otaibi",
    );
  });

  it("keeps ordinary names intact", () => {
    expect(displayNameFromSlug("nouf-rashid-753615256")).toBe("Nouf Rashid");
  });
});
