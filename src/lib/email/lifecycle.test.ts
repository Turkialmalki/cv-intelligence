import { describe, expect, it } from "vitest";

import {
  LIFECYCLE_TEMPLATES,
  buildLifecycleEmail,
  type LifecycleTemplate,
} from "./lifecycle";

const URL = "https://cv.example.com/r/abcdefghijklmnop";

describe("lifecycle emails", () => {
  it("renders every template in both languages", () => {
    for (const template of LIFECYCLE_TEMPLATES) {
      for (const locale of ["en", "ar"] as const) {
        const email = buildLifecycleEmail({
          template,
          name: "Ahmed",
          locale,
          url: URL,
        });
        expect(email.subject.length).toBeGreaterThan(0);
        expect(email.html).toContain("<!doctype html>");
        expect(email.text.length).toBeGreaterThan(0);
      }
    }
  });

  it("sets the document direction from the locale", () => {
    const arabic = buildLifecycleEmail({
      template: "report_reminder",
      name: "أحمد",
      locale: "ar",
      url: URL,
    });
    expect(arabic.html).toContain('dir="rtl"');

    const english = buildLifecycleEmail({
      template: "report_reminder",
      name: "Ahmed",
      locale: "en",
      url: URL,
    });
    expect(english.html).toContain('dir="ltr"');
  });

  it("escapes a name that contains markup", () => {
    const email = buildLifecycleEmail({
      template: "report_reminder",
      name: '<img src=x onerror="alert(1)">',
      locale: "en",
      url: URL,
    });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img");
  });

  it("uses the candidate's real finding when one is supplied", () => {
    const email = buildLifecycleEmail({
      template: "report_opened_no_purchase",
      name: "Ahmed",
      locale: "en",
      url: URL,
      topFindingTitle: "Your bullets describe duties, not results",
    });
    expect(email.text.toLowerCase()).toContain(
      "your bullets describe duties, not results",
    );
  });

  it("stays generic rather than inventing a finding when none is known", () => {
    const email = buildLifecycleEmail({
      template: "report_opened_no_purchase",
      name: "Ahmed",
      locale: "en",
      url: URL,
      topFindingTitle: null,
    });
    expect(email.text).toContain("how your experience is positioned");
  });

  it("links back to the report wherever there is a call to action", () => {
    const withCta: LifecycleTemplate[] = [
      "report_reminder",
      "checkout_reminder",
      "final_delivery",
      "linkedin_upsell",
    ];
    for (const template of withCta) {
      const email = buildLifecycleEmail({
        template,
        name: "Ahmed",
        locale: "en",
        url: URL,
      });
      expect(email.text).toContain(URL);
    }
  });

  it("tells every recipient how to opt out", () => {
    for (const locale of ["en", "ar"] as const) {
      const email = buildLifecycleEmail({
        template: "linkedin_upsell",
        name: "Ahmed",
        locale,
        url: URL,
      });
      expect(email.text.length).toBeGreaterThan(0);
      // The footer carries the opt-out in both languages.
      expect(email.html).toContain(locale === "ar" ? "أخرى" : "reply to this email");
    }
  });
});
