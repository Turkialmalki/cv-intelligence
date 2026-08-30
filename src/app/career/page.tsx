import type { Metadata } from "next";

import { CareerEntry } from "@/components/career/CareerEntry";

/**
 * The public career-preview entry point.
 *
 * This one *is* meant to be found — it is the top of the self-serve funnel,
 * and the only acquisition path where the person is handing over their own
 * material deliberately. The individual previews it produces are unlisted;
 * this page is not.
 */
export const metadata: Metadata = {
  title: "Your career preview",
  description:
    "Your experience might not be the problem — how it's presented might be. Get a private preview of what your professional profile says about you, and what it could say instead.",
  openGraph: {
    type: "website",
    title: "Your experience might not be the problem.",
    description:
      "See what your professional profile actually says about you — and what it could say instead.",
  },
  robots: { index: true, follow: true },
};

export default function CareerLandingPage() {
  return <CareerEntry />;
}
