import { parseDateRange } from "../../analysis/normalize";
import { cleanExtractedText, isBulletLine, normalizeForMatch } from "../../analysis/text";

import { classifyLine } from "./classify";

/**
 * Cleaning a pasted LinkedIn profile.
 *
 * When a profile page is selected and copied, the text that lands on the
 * clipboard is the rendered DOM: every accessible label is duplicated, the
 * navigation chrome comes along, and each role's title appears twice in a
 * row. Fed straight into the CV normaliser it produces doubled roles and a
 * skills list full of "Show all 12 skills".
 *
 * This is the single highest-leverage piece of the manual path, because the
 * manual path is the one that always works. Ten seconds of the operator's
 * time (open profile, select all, copy, paste) yields a profile of roughly
 * the same quality as a CV — provided the chrome is removed first.
 *
 * Nothing here rewrites the person's words. It only removes interface text
 * and collapses the duplication the DOM introduced.
 */

/**
 * Interface strings, matched against folded text.
 *
 * Exact-match entries only, apart from the prefix list below: a substring
 * match on "Follow" would delete a bullet about following up with clients.
 */
const UI_EXACT = new Set(
  [
    "skip to main content", "linkedin", "home", "my network", "jobs",
    "messaging", "notifications", "me", "for business", "try premium",
    "try premium for free", "connect", "follow", "following", "message",
    "more", "save", "saved", "share profile", "contact info",
    "show all", "see more", "see less", "show more", "show less",
    "add profile section", "open to", "open to work", "enhance profile",
    "resources", "activity", "posts", "comments", "videos", "images",
    "documents", "newsletters", "people also viewed", "people you may know",
    "you might like", "promoted", "ad", "status is offline",
    "status is reachable", "verified", "premium", "top voice",
    "about", "experience", "education", "skills", "licenses & certifications",
    "licenses and certifications", "projects", "courses", "honors & awards",
    "honors and awards", "recommendations", "languages", "interests",
    "volunteering", "publications", "certifications",
    "المزيد", "متابعة", "تواصل", "رسالة", "عرض الكل", "الرئيسية",
  ].map(normalizeForMatch),
);

/** Lines beginning with these are interface text whatever follows. */
const UI_PREFIXES = [
  "show all", "see all", "show credential", "see credential",
  "endorsed by", "endorsements", "· ", "connections", "followers",
  "mutual connection", "shared connection", "joined ", "member since",
  "report this profile", "copy link to profile", "about this profile",
  "عرض الكل", "متابع", "اتصال",
].map(normalizeForMatch);

/**
 * Metadata LinkedIn appends to the end of an otherwise useful line.
 *
 * The location line arrives as "Riyadh, Saudi Arabia · 500+ connections". The
 * location is worth keeping and the connection count is noise, so this trims
 * the suffix rather than dropping the whole line — which would cost the
 * person's location, one of the few identity facts a paste reliably carries.
 */
const TRAILING_METADATA = [
  /\s*[·|•,]\s*\d[\d,]*\+?\s*(?:connections?|followers?)\s*$/i,
  /\s*[·|•,]\s*\d+(?:st|nd|rd|th)\+?(?:\s*degree)?(?:\s*connection)?\s*$/i,
];

function trimTrailingMetadata(line: string): string {
  let result = line;
  for (const pattern of TRAILING_METADATA) {
    result = result.replace(pattern, "");
  }
  return result.trim();
}

/** Lines that are pure metadata rather than career content. */
const METADATA_RE = [
  /^\d+(?:,\d{3})*\+?\s*(?:connections?|followers?)$/i,
  /^\d+(?:st|nd|rd|th)(?:\+)?(?:\s*degree)?(?:\s*connection)?$/i,
  /^show all \d+/i,
  /^\d+ (?:skills?|endorsements?|recommendations?|courses?)$/i,
  /^·$/,
  /^\s*$/,
];

/**
 * Employment-type suffixes LinkedIn appends to a role.
 *
 * Dropped rather than kept. They arrive on their own line where the CV
 * normaliser reads them as a role header, and they carry nothing the analysis
 * uses — whereas leaving one in put the word "Full-time" onto a prospect's
 * proposed headline where their job title should have been.
 */
export const EMPLOYMENT_TYPES = new Set(
  [
    "full-time", "part-time", "self-employed", "freelance", "contract",
    "internship", "apprenticeship", "seasonal", "permanent", "temporary",
    "دوام كامل", "دوام جزئي", "عمل حر", "تدريب", "عقد",
  ].map(normalizeForMatch),
);

/** LinkedIn's computed tenure ("· 5 yrs 3 mos"), which is not a date range. */
const DURATION_SUFFIX =
  /\s*[·|•]\s*(?:\d+\s*(?:yrs?|years?|mos?|months?|سنة|سنوات|شهر|أشهر)\s*)+$/i;

/** An employment type wherever it sits on a line, alone or as a suffix. */
function stripEmploymentType(line: string): string {
  const parts = line
    .split(/\s*[·|•]\s*/)
    .filter((part) => part.trim() && !EMPLOYMENT_TYPES.has(normalizeForMatch(part)));
  return parts.join(" · ").trim();
}

/**
 * Markers that open a post in the profile's activity feed.
 *
 * A "select all" on a LinkedIn profile captures the activity section, and
 * that section is mostly *other people's* writing: reposted articles, the
 * headlines of everyone whose post was shared, comment text. Fed into the
 * analysis it is indistinguishable from the subject's own material.
 *
 * The cost is not cosmetic. One real preview drew its career themes — and so
 * its proposed positioning — from the HR headlines of four strangers whose
 * posts the subject had reshared, and told a customer-service professional
 * her field was HR. The evidence corpus is also what the quality gate checks
 * generated claims against, so foreign text there weakens the one mechanism
 * that stops the product inventing things.
 */
const FEED_OPENERS = [
  /reposted this\s*$/i,
  /^view\s+.+?(?:’s|'s)\s+profile/i,
  /^view company:/i,
  /commented on this/i,
];

/**
 * Whether a line ends the feed and returns us to the person's own profile.
 *
 * A confidently-classified job title or employer means the experience
 * section has started. Foreign headlines in the feed do not trigger it:
 * they are long, multi-part strings ("Remote Senior Accountant · Chief
 * Accountant · IFRS & Tax Compliance"), which classify as free text rather
 * than as a title.
 */
function endsFeed(line: string): boolean {
  if (isSectionHeading(line)) return true;
  if (parseDateRange(line) !== null) return true;

  const classified = classifyLine(line);
  return (
    (classified.classification === "job_title" ||
      classified.classification === "employer") &&
    classified.confidence >= 0.85 &&
    line.trim().split(/\s+/).length <= 8
  );
}

export interface LinkedInPasteResult {
  text: string;
  /** True when the input carried enough LinkedIn markers to be one. */
  looksLikeLinkedIn: boolean;
  removedLines: number;
}

/**
 * Whether a blob of text plausibly came from a LinkedIn profile page.
 *
 * Used to decide whether to apply this cleanup at all — a pasted CV should go
 * to the normaliser untouched, because none of the duplication rules apply
 * and collapsing repeated lines in a CV would lose real content.
 */
export function looksLikeLinkedInPaste(text: string): boolean {
  const lines = text.split("\n").map((line) => normalizeForMatch(line.trim()));
  const markers = [
    "experience", "education", "about", "skills", "connections", "followers",
    "show all", "endorsed by", "licenses & certifications", "open to work",
  ].map(normalizeForMatch);

  const hits = markers.filter((marker) =>
    lines.some((line) => line === marker || line.startsWith(marker)),
  ).length;

  // Two structural markers, or one plus the duplication signature.
  if (hits >= 3) return true;
  return hits >= 1 && duplicationRatio(lines) > 0.15;
}

/** Fraction of lines that are an immediate repeat of the line above. */
function duplicationRatio(normalizedLines: readonly string[]): number {
  const nonEmpty = normalizedLines.filter(Boolean);
  if (nonEmpty.length < 6) return 0;
  let repeats = 0;
  for (let i = 1; i < nonEmpty.length; i += 1) {
    if (nonEmpty[i] && nonEmpty[i] === nonEmpty[i - 1]) repeats += 1;
  }
  return repeats / nonEmpty.length;
}

export function cleanLinkedInPaste(raw: string): LinkedInPasteResult {
  const cleaned = cleanExtractedText(raw);
  const looksLikeLinkedIn = looksLikeLinkedInPaste(cleaned);

  if (!looksLikeLinkedIn) {
    return { text: cleaned, looksLikeLinkedIn: false, removedLines: 0 };
  }

  const input = cleaned.split("\n");
  const output: string[] = [];
  let removed = 0;
  let previousNormalized = "";
  let inFeed = false;

  for (const rawLine of input) {
    const line = trimTrailingMetadata(rawLine.trim());

    // --- Activity feed ---------------------------------------------------
    if (line && !inFeed && FEED_OPENERS.some((re) => re.test(line))) {
      inFeed = true;
    }
    if (inFeed) {
      if (line && endsFeed(line)) {
        inFeed = false;
      } else {
        if (line) removed += 1;
        previousNormalized = "";
        continue;
      }
    }

    if (!line) {
      // Blank lines are the only section separators that survive, so they are
      // kept — but never two in a row.
      if (output[output.length - 1] !== "") output.push("");
      continue;
    }

    const normalized = normalizeForMatch(line);

    // The DOM's doubled label. LinkedIn emits the visible text and its
    // accessible twin back to back, so an exact immediate repeat is always
    // duplication rather than emphasis.
    if (normalized && normalized === previousNormalized) {
      removed += 1;
      continue;
    }

    if (isChrome(line, normalized)) {
      removed += 1;
      previousNormalized = "";
      continue;
    }

    // An employment type is not a position. Dropping it is what stops
    // "Full-time" being read as a job title further down the pipeline.
    if (EMPLOYMENT_TYPES.has(normalized)) {
      removed += 1;
      previousNormalized = "";
      continue;
    }

    /*
     * The same argument, generalised.
     *
     * A role block on LinkedIn carries its title, employer, dates, a skills
     * chip and a work arrangement as sibling lines of similar length. The
     * restructuring step below recognises a header by its dates or an
     * organisation-shaped token, so every *other* line in the block is a
     * candidate to be misread as a title — and these were:
     *
     *   "رضاء العميل, إجادة الكمبيوتر and +12 skills" → job title
     *   "On-site"                                     → job title
     *
     * Both are rendered markup rather than anything the person wrote, so
     * they are dropped outright. Locations are deliberately *not* dropped
     * here: the header's location line is one of the few identity facts a
     * paste reliably carries, and removing it to solve a role-block problem
     * would trade one bug for another. `isHeaderish` refuses them instead.
     */
    const classified = classifyLine(line);
    if (
      (classified.classification === "skill_or_topic" &&
        classified.confidence >= 0.9) ||
      classified.classification === "work_arrangement"
    ) {
      removed += 1;
      previousNormalized = "";
      continue;
    }

    const withoutType = stripEmploymentType(line).replace(DURATION_SUFFIX, "");
    if (!withoutType) {
      removed += 1;
      previousNormalized = "";
      continue;
    }

    output.push(withoutType);
    previousNormalized = normalizeForMatch(withoutType);
  }

  const restructured = restructureRoles(output);

  return {
    text: restructured.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    looksLikeLinkedIn: true,
    removedLines: removed,
  };
}

/**
 * Rebuilds each role into the one-line header the CV normaliser expects.
 *
 * LinkedIn lays a role out over three lines:
 *
 *     Director of Engineering
 *     STC Pay
 *     Apr 2020 - Present
 *
 * The normaliser recognises a role header by its dates or by an
 * organisation-shaped token, so the *title* line — which carries no dates and
 * usually no organisation word — is not recognised as part of the role at
 * all. It was being dropped, and the employer was being promoted into the job
 * title. That is how "STC Pay" ended up as a proposed job title, which is
 * both wrong and obviously wrong to the person reading it.
 *
 * Joining the three into `Title — Employer — Dates` gives the normaliser the
 * shape it already parses correctly. The guards are what keep this safe: only
 * short, unpunctuated lines immediately above a date line are absorbed, so a
 * description sentence from the role above is never swallowed into a header.
 */
const EXPERIENCE_HEADINGS = new Set(
  ["experience", "work experience", "الخبرات", "الخبرة", "الخبرة العملية"].map(
    normalizeForMatch,
  ),
);

function restructureRoles(lines: readonly string[]): string[] {
  const output: string[] = [];

  /*
   * Whether the paste ever named its experience section.
   *
   * The CV normaliser locates experience by its heading. A LinkedIn page in
   * an Arabic UI, or a partial copy, frequently arrives without one — and
   * then every rebuilt role header below is parsed as loose text and the
   * profile comes back with zero experience. That is not a hypothetical: it
   * is the state the live record was in, and it is why the parser was
   * guessing at role titles from sibling lines in the first place.
   *
   * So when a header has been rebuilt confidently — title, employer and a
   * real date range — and no heading has been seen, one is emitted. It
   * anchors the section without inventing any content: every fact under it
   * came from the person's own paste.
   */
  let sawExperienceHeading = false;
  let insertedHeading = false;

  /**
   * Whether we are inside a role, and so whether the next plain line is one
   * of its description points.
   *
   * A LinkedIn description arrives as a bare sentence — the bullet glyph does
   * not survive the copy. The CV normaliser therefore has to guess whether
   * such a line is a description or a new role header, and its guess is that
   * a line naming an organisation is a header. For a banking professional
   * that misfires on every other sentence: "Responsible for the digital
   * banking platform" contains "bank", so it was being folded into the role
   * header and stopped counting as described work — which silently cost the
   * achievement and experience scores for precisely the audience this product
   * is aimed at.
   *
   * Restoring the glyph removes the guess. These lines genuinely are the
   * role's bullets, and the normaliser strips the glyph again on the way in,
   * so no text is altered.
   */
  let inRole = false;

  const isHeaderish = (candidate: string | undefined): boolean => {
    if (!candidate) return false;
    const text = candidate.trim();
    if (!text || text.length > 70) return false;
    if (wordCountOf(text) > 9) return false;
    // A description ends in a full stop; a title and an employer do not.
    if (/[.!?؟:]$/.test(text)) return false;
    if (parseDateRange(text) !== null) return false;
    if (isSectionHeading(text)) return false;

    /*
     * A place is not a role header.
     *
     * LinkedIn renders the role's location directly above its date line —
     * exactly the position this function absorbs from — so "Al Kharj,
     * Riyadh, Saudi Arabia · On-site" was being pulled into the header and
     * then promoted to job title. The classifier decides this structurally
     * as well as by gazetteer, so a city it has never seen is still caught
     * by its trailing work arrangement.
     *
     * Locations survive the cleaning pass because the header's location line
     * is worth keeping; they are refused here, where the damage was done.
     */
    const classified = classifyLine(text);
    if (classified.classification === "location" && classified.confidence >= 0.85) {
      return false;
    }
    if (classified.classification === "skill_or_topic" && classified.confidence >= 0.9) {
      return false;
    }

    return true;
  };

  for (const line of lines) {
    const text = line.trim();

    if (text && parseDateRange(text) !== null && output.length > 0) {
      // Absorb at most the two lines above: title and employer.
      const absorbed: string[] = [];
      while (absorbed.length < 2 && isHeaderish(output[output.length - 1])) {
        const previous = output.pop();
        if (previous) absorbed.unshift(previous.trim());
      }

      if (absorbed.length > 0) {
        if (!sawExperienceHeading && !insertedHeading) {
          output.push("Experience");
          insertedHeading = true;
        }
        output.push([...absorbed, text].join(" — "));
        // A blank line after the header.
        //
        // The CV normaliser rejoins lines that a PDF's column width split
        // mid-sentence, and a rebuilt header is long and unpunctuated — so
        // without this it absorbs the role's first description line, which
        // then stops being counted as described work at all. A blank line is
        // dropped during parsing, so this costs nothing and is invisible.
        output.push("");
        inRole = true;
        continue;
      }
    }

    if (text && EXPERIENCE_HEADINGS.has(normalizeForMatch(text))) {
      sawExperienceHeading = true;
    }

    // A new section ends the role we were in.
    if (text && isSectionHeading(text)) {
      inRole = false;
      output.push(line);
      continue;
    }

    // Only mark lines that are unambiguously descriptions. A short,
    // unpunctuated line inside a role is far more likely to be the title or
    // employer of the *next* role, and glyphing it would hide that role's
    // header from the absorb step above — collapsing an entire career into
    // one position.
    /*
     * A place is not a description point either.
     *
     * `isHeaderish` now refuses locations, which stops them becoming job
     * titles — but it also drops them through to the glyphing step below,
     * where "Al Kharj, Riyadh, Saudi Arabia · On-site" was being written
     * into the role's bullets and then printed on the CV preview as though
     * it were something the person had said about their work.
     */
    if (inRole && text) {
      const classified = classifyLine(text);
      if (
        (classified.classification === "location" && classified.confidence >= 0.85) ||
        classified.classification === "work_arrangement"
      ) {
        continue;
      }
    }

    if (inRole && text && !isBulletLine(text) && !isHeaderish(text)) {
      // A description wrapped by the source's column width is one sentence,
      // not two bullets. Glyphing each line separately produced CV lines that
      // stop mid-clause — "Led the payments integration team and coordinating
      // with" — which is worse than the candidate's own wording and appears
      // in the artifact the prospect is shown as the finished deliverable.
      //
      // The join is deliberately conservative: only a line opening with a
      // lowercase Latin letter, following a bullet left unterminated. A role
      // title or employer is capitalised, so this cannot swallow the header
      // of the next position. Arabic carries no case signal and is left
      // alone rather than joined on a guess.
      const previousIndex = output.length - 1;
      const previous = output[previousIndex];

      if (
        previous !== undefined &&
        previous.startsWith("• ") &&
        !/[.!?:؟।]$/.test(previous.trim()) &&
        /^[a-z]/.test(text)
      ) {
        output[previousIndex] = `${previous.trim()} ${text}`;
        continue;
      }

      output.push(`• ${text}`);
      continue;
    }

    output.push(line);
  }

  return output;
}

function wordCountOf(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const SECTION_HEADINGS = new Set(
  [
    "about", "experience", "education", "skills", "projects", "courses",
    "certifications", "licenses & certifications", "languages",
    "honors & awards", "volunteering", "publications", "recommendations",
  ].map(normalizeForMatch),
);

function isSectionHeading(text: string): boolean {
  return SECTION_HEADINGS.has(normalizeForMatch(text));
}

function isChrome(line: string, normalized: string): boolean {
  if (!normalized) return true;
  if (METADATA_RE.some((re) => re.test(line))) return true;
  if (UI_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;

  // Section headings are kept — the CV normaliser needs them to find the
  // sections — even though several of them also appear in UI_EXACT.
  if (isSectionHeading(normalized)) return false;

  return UI_EXACT.has(normalized);
}

/**
 * The headline, which on a pasted profile is the line directly under the
 * name and is the single field the preview most wants.
 *
 * Returned separately rather than left to the CV normaliser's heuristics,
 * because on a LinkedIn paste its position is known exactly: name, then
 * headline, then location.
 */
export function extractPastedHeadline(cleanedText: string): {
  name: string | null;
  headline: string | null;
  location: string | null;
} {
  const lines = cleanedText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);

  const name = lines[0] && lines[0].length <= 60 && !/\d/.test(lines[0])
    ? lines[0]
    : null;
  if (!name) return { name: null, headline: null, location: null };

  const headline =
    lines[1] && lines[1].length >= 4 && lines[1].length <= 220 ? lines[1] : null;

  const location =
    lines[2] && lines[2].length <= 90 && /,|·/.test(lines[2]) ? lines[2] : null;

  return { name, headline, location };
}
