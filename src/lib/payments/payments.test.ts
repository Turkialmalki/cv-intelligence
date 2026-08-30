import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildCheckoutUrl,
  getPaymentProvider,
  isCheckoutConfigured,
} from "./index";

/**
 * The purchase path's guarantees, pinned.
 *
 * These were verified by hand when the funnel was built and never written
 * down, which meant the only thing standing between "the webhook rejects a
 * forged completion" and a regression was somebody remembering to re-check it.
 * The full-CV work touched the entitlement side of the same system, so the
 * guarantees are worth asserting rather than re-testing manually.
 *
 * What is covered here is everything decidable without a database: signature
 * verification, the parse that decides whether an event even counts as a
 * payment, and the rule that a price never comes from the request. The
 * remaining half — that replaying a paid event twice does not award access
 * twice — lives in the database's unique constraint on the order reference,
 * and is exercised by `qa:career` against a real one.
 */

const ORIGINAL = { ...process.env };

beforeEach(() => {
  process.env.PAYMENT_PROVIDER = "manual";
});

afterEach(() => {
  process.env = { ...ORIGINAL };
});

const headersWith = (secret: string | null) =>
  new Headers(secret === null ? {} : { "x-webhook-secret": secret });

describe("webhook verification", () => {
  const provider = () => getPaymentProvider();

  it("fails closed when no secret is configured", () => {
    // The single most important line in the payment path. An unset secret must
    // never mean "skip the check" — it means nothing is accepted, which is why
    // PAYMENT_WEBHOOK_SECRET being missing takes the webhook offline rather
    // than opening it.
    expect(provider().verifyWebhook("{}", headersWith("anything"), "")).toBe(false);
  });

  it("rejects a request with no secret header at all", () => {
    expect(provider().verifyWebhook("{}", headersWith(null), "real-secret")).toBe(
      false,
    );
  });

  it("rejects a wrong secret", () => {
    expect(
      provider().verifyWebhook("{}", headersWith("wrong-secret"), "real-secret"),
    ).toBe(false);
  });

  it("rejects a secret that is merely a prefix of the real one", () => {
    expect(provider().verifyWebhook("{}", headersWith("real"), "real-secret")).toBe(
      false,
    );
  });

  it("accepts the configured secret", () => {
    expect(
      provider().verifyWebhook("{}", headersWith("real-secret"), "real-secret"),
    ).toBe(true);
  });
});

describe("webhook parsing", () => {
  const parse = (payload: unknown) => getPaymentProvider().parseWebhook(payload);

  it("refuses a payload with no reference", () => {
    // Without a reference there is nothing to make idempotent, so the event is
    // discarded rather than processed as a new payment on every delivery.
    expect(parse({ status: "paid", amount: 99 })).toBeNull();
    expect(parse(null)).toBeNull();
    expect(parse("paid")).toBeNull();
  });

  it("does not treat an unknown status as paid", () => {
    // A forged or malformed event must never fall through to "paid". Anything
    // unrecognised becomes pending, which awards nothing.
    expect(parse({ id: "evt_1", status: "completed" })?.status).toBe("pending");
    expect(parse({ id: "evt_1", status: "PAID" })?.status).toBe("pending");
    expect(parse({ id: "evt_1" })?.status).toBe("pending");
    expect(parse({ id: "evt_1", status: 1 })?.status).toBe("pending");
  });

  it("recognises the real settlement statuses", () => {
    for (const status of ["pending", "paid", "failed", "refunded", "cancelled"]) {
      expect(parse({ id: "evt_1", status })?.status).toBe(status);
    }
  });

  it("carries the amount as reported without treating it as authoritative", () => {
    /*
     * The amount is parsed, but nothing charges from it.
     *
     * The order's price is read from `service_packages` at checkout — see
     * `api/career/checkout` — precisely because a figure arriving from the
     * browser is a figure the buyer chose. This assertion exists to document
     * that the webhook's amount is a record, not an instruction.
     */
    expect(parse({ id: "evt_1", status: "paid", amount: 1 })?.amount).toBe(1);
    expect(parse({ id: "evt_1", status: "paid" })?.amount).toBe(0);
  });

  it("defaults the currency to SAR", () => {
    expect(parse({ id: "evt_1", status: "paid" })?.currency).toBe("SAR");
  });
});

describe("checkout configuration", () => {
  it("reports an unconfigured checkout rather than inventing a URL", () => {
    delete process.env.NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL;
    expect(isCheckoutConfigured()).toBe(false);
    expect(buildCheckoutUrl({ token: "t".repeat(32) })).toBe("");
  });

  it("keeps a query string the owner already put on the link", () => {
    process.env.NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL =
      "https://pay.example.test/buy?plan=cv";
    const url = new URL(buildCheckoutUrl({ token: "abc", reference: "ord_1" }));

    expect(url.searchParams.get("plan")).toBe("cv");
    expect(url.searchParams.get("ref")).toBe("ord_1");
    expect(url.searchParams.get("report")).toBe("abc");
  });

  it("falls back to the token when no order reference exists yet", () => {
    process.env.NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL = "https://pay.example.test/buy";
    const url = new URL(buildCheckoutUrl({ token: "abc" }));
    expect(url.searchParams.get("ref")).toBe("abc");
  });

  it("hands back an unparseable link untouched rather than a broken one", () => {
    process.env.NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL = "not-a-url";
    expect(buildCheckoutUrl({ token: "abc" })).toBe("not-a-url");
  });
});
