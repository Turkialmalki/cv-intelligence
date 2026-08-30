import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  CareerPreviewExperience,
  type CareerPreviewData,
} from "@/components/career/CareerPreviewExperience";
import { analyzeCareerPresence } from "@/lib/career/analysis";
import { buildArtifacts } from "@/lib/career/artifacts";
import { buildFullCVDocument } from "@/lib/career/artifacts/fullCv";
import {
  LEAD_A_STRONG_WEAK_POSITIONING,
  LEAD_B_WEAK_CV,
  LEAD_C_STRONG_SENIOR,
} from "@/lib/career/__fixtures__/profiles";
import { generateIntelligence } from "@/lib/career/intelligence";
import { buildCareerProfile } from "@/lib/career/normalize";
import { buildHeroCopy, buildPersonalNote } from "@/lib/career/note";
import { recommendOffer } from "@/lib/career/offer";
import { rewriteCareerDocument } from "@/lib/career/rewrite";
import {
  toShowroomFullCV,
  toShowroomIntelligence,
  toShowroomOffer,
  toShowroomPresence,
} from "@/lib/career/showroomContract";
import { greetingName } from "@/lib/career/profile";
import { isUsableJobTitle } from "@/lib/career/sources/classify";
import {
  cleanLinkedInPaste,
  extractPastedHeadline,
} from "@/lib/career/sources/linkedinPaste";
import { themeLabel } from "@/lib/career/themes";
import { buildVisualTheme } from "@/lib/career/visualTheme";
import { previewWatermarkLabel } from "@/lib/career/watermark";
import { getServicePackages } from "@/lib/packages";

/**
 * A design harness for the career preview. Development only.
 *
 * The real preview needs a lead, a stored profile and a minted token, which
 * makes iterating on the layout expensive and makes every design change a
 * write to the production database. This renders the same component from the
 * synthetic fixtures instead, so the page can be opened at any viewport and
 * in either language with no database involved at all.
 *
 *   /dev/career-preview?case=b&locale=ar
 *
 * It refuses to render outside development. The fixtures are invented people,
 * but the component is the one that shows real prospects their careers, and a
 * demo surface reachable in production is exactly the sort of thing that ends
 * up indexed.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Career preview harness",
  robots: { index: false, follow: false, nocache: true },
};

const CASES = {
  a: { label: "Strong experience, weak positioning", text: LEAD_A_STRONG_WEAK_POSITIONING },
  b: { label: "Real work described as duties", text: LEAD_B_WEAK_CV },
  c: { label: "Strong senior professional", text: LEAD_C_STRONG_SENIOR },
} as const;

export default async function CareerPreviewHarness({
  searchParams,
}: {
  searchParams: Promise<{ case?: string; locale?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();

  const params = await searchParams;
  const key = (params.case ?? "a").toLowerCase() as keyof typeof CASES;
  const fixture = CASES[key] ?? CASES.a;
  const locale = params.locale === "ar" ? "ar" : "en";

  // The real ingestion path, so the harness cannot flatter the parser.
  const cleaned = cleanLinkedInPaste(fixture.text);
  const header = cleaned.looksLikeLinkedIn
    ? extractPastedHeadline(cleaned.text)
    : { name: null, headline: null, location: null };

  const profile = buildCareerProfile({
    text: cleaned.text,
    source: cleaned.looksLikeLinkedIn ? "linkedin_import" : "manual",
    known: {
      name: header.name,
      nameConfirmed: Boolean(header.name),
      headline: header.headline,
      location: header.location,
    },
  });

  const analysis = analyzeCareerPresence(profile);
  const intelligence = generateIntelligence(profile, analysis);
  const offer = recommendOffer({
    profile,
    analysis,
    cvScore: null,
    purchasedPackages: [],
  });
  const packages = await getServicePackages({ includeUpsells: true });
  const firstName = greetingName(profile);
  const artifacts = buildArtifacts(profile, intelligence);

  // Deterministic in the harness regardless of configuration: iterating on the
  // layout must not bill a model call per bullet on every page refresh.
  const rewrite = await rewriteCareerDocument(profile, { deterministicOnly: true });
  const fullCvDocument = buildFullCVDocument(
    profile,
    intelligence.headline.proposed,
    rewrite,
  );

  const theme = buildVisualTheme({
    persona: artifacts.persona,
    careerThemes: profile.inferred.careerThemes,
    seed: profile.identity.name ?? key,
  });

  const data: CareerPreviewData = {
    token: "dev-harness-token",
    firstName,
    displayTitle: isUsableJobTitle(profile.identity.currentTitle)
      ? profile.identity.currentTitle
      : null,
    profileImageUrl: profile.identity.profileImageUrl,
    theme,
    artifacts,
    fullCv: fullCvDocument.grounded ? toShowroomFullCV(fullCvDocument) : null,
    watermarkLabel: previewWatermarkLabel(),
    note: buildPersonalNote(profile, analysis, firstName),
    hero: buildHeroCopy(profile, analysis, firstName),
    snapshot: {
      years: profile.inferred.yearsExperience,
      roles: profile.experience.length,
      skills: profile.skills.length,
      themes: profile.inferred.careerThemes.map((label) => ({
        en: label,
        ar: themeLabel(label, "ar"),
      })),
      strengthCount: analysis.dimensions.filter((d) => d.percentage >= 60).length,
      opportunityCount: analysis.opportunities.length,
    },
    presence: toShowroomPresence(analysis),
    intelligence: toShowroomIntelligence(intelligence),
    offer: toShowroomOffer(offer),
    packages,
    cvUnlockPackage: packages.find((entry) => entry.id === "cv_unlock") ?? null,
    purchasedPackageIds: [],
    primaryPackage:
      packages.find((entry) => entry.id === offer.primaryOffer) ?? null,
    secondaryPackage:
      packages.find((entry) => entry.id === offer.secondaryOffer) ?? null,
    preferredLocale: locale,
  };

  return <CareerPreviewExperience {...data} />;
}
