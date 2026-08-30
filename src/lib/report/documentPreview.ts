import { THRESHOLDS } from "../analysis/config";
import { CANONICAL_ORDER, EXPECTED_SECTIONS, type SectionType } from "../analysis/lexicon";
import { normalizeCV, type CVDocument, type CVSection } from "../analysis/normalize";
import type { ComparisonLine, CVLanguage } from "../analysis/schema";
import {
  containsFiller,
  hasMetric,
  startsWithWeakOpener,
} from "../analysis/signals";

/**
 * The side-by-side document view.
 *
 * The most persuasive thing this product can show a candidate is their own CV
 * next to what it could be. Both sheets are built from one source — the text
 * actually extracted from their upload — so the comparison is real rather
 * than illustrative.
 *
 * Which lines get rewritten is **not decided here**. It comes from the
 * engine's own `comparison` array, the same vetted list the line-level
 * before/after cards render. That matters for two reasons: the two sections
 * of the report can never disagree about what is wrong, and this module
 * cannot invent a judgement the scoring engine did not make. An earlier
 * version guessed at bullet-ness from word counts and cheerfully appended
 * "[add measurable result]" to job titles and employer names.
 *
 * The honesty rules are the engine's, unchanged:
 *
 *   * The "before" side is verbatim. Nothing is reworded or dramatised, and a
 *     line is only marked as a problem if the engine actually deducted for it.
 *   * The "after" side contains no fact that was not in the "before". Where a
 *     number is missing, the sentence is left as a finished sentence and the
 *     ask is carried alongside it as an `opportunity` — never spliced into
 *     the prose, which made the rewrite look like an unfinished template. It
 *     never invents an employer, metric, team size or outcome.
 *
 * It is a structural preview, not a finished document — the finished document
 * is the thing being sold, and a human writes it.
 */

/** A problem detected on one specific line, mirroring the engine's signals. */
export type PreviewFlag =
  | "weak_opener"
  | "no_metric"
  | "too_long"
  | "filler"
  | "wall_of_text";

export const PREVIEW_FLAG_LABELS: Record<
  PreviewFlag,
  { en: string; ar: string }
> = {
  weak_opener: { en: "Duty, not achievement", ar: "مهمة، وليست إنجازاً" },
  no_metric: { en: "No measurable result", ar: "بلا نتيجة قابلة للقياس" },
  too_long: { en: "Too long to scan", ar: "أطول من أن يُقرأ سريعاً" },
  filler: { en: "Filler wording", ar: "صياغة حشو" },
  wall_of_text: { en: "Wall of text", ar: "كتلة نصية" },
};

export interface PreviewLine {
  id: string;
  text: string;
  isBullet: boolean;
  flags: PreviewFlag[];
  /** True on the "after" side when this line was materially changed. */
  changed?: boolean;
  /**
   * On the "after" side: a figure only the candidate can supply. Held apart
   * from `text` so the rewrite reads as a finished sentence and the ask reads
   * as an ask — never as a half-filled template.
   */
  opportunity?: string | null;
}

export interface PreviewSection {
  type: SectionType | "header";
  heading: string;
  lines: PreviewLine[];
  /** Set on the "after" side for a section the CV does not currently have. */
  missing?: boolean;
}

export interface DocumentPreview {
  language: CVLanguage;
  contact: {
    name: string | null;
    detail: string[];
  };
  before: PreviewSection[];
  after: PreviewSection[];
  /** Sections of the rewrite held back behind the paywall. */
  lockedSections: number;
  /** Lines the preview did not show, so the UI can say so honestly. */
  truncatedLines: number;
}

/** How much of the document each side shows before it is cut off. */
const MAX_SECTIONS = 3;
const MAX_LINES_PER_SECTION = 6;

/**
 * Below this many genuinely rewritten lines the comparison is suppressed
 * entirely — see the note at the end of `buildDocumentPreview`.
 */
const MIN_MATERIAL_CHANGES = 2;

/** Collapses whitespace and case so a line can be matched across sources. */
function key(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Whether a rewrite changed anything worth showing.
 *
 * The rewriters normalise terminal punctuation, so an already-strong bullet
 * comes back byte-different but semantically identical. Counting that as an
 * improvement would put two identical-looking sheets in front of a candidate,
 * which reads as broken and undercuts every honest claim around it.
 */
function materiallyDifferent(before: string, after: string): boolean {
  const strip = (value: string) =>
    key(value).replace(/[.,;:!?،؛؟]+$/g, "").trim();
  return strip(before) !== strip(after);
}

/** Drops duplicates and any entry already contained in a longer one. */
function dedupe(values: string[]): string[] {
  const kept: string[] = [];
  for (const value of values) {
    const needle = value.trim();
    if (!needle) continue;
    const lower = needle.toLowerCase();
    if (kept.some((existing) => existing.toLowerCase().includes(lower))) {
      continue;
    }
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      if (lower.includes(kept[i]!.toLowerCase())) kept.splice(i, 1);
    }
    kept.push(needle);
  }
  return kept;
}

/**
 * Flags for a line the engine already judged improvable.
 *
 * Only ever called on such a line, so these annotate a real deduction rather
 * than second-guessing the score.
 */
/**
 * At most this many marks on one line.
 *
 * A line can genuinely trip four detectors at once, and rendering all four
 * turns a document review into a code diff — the candidate stops reading the
 * sentence and starts counting the badges. The flags are pushed in descending
 * order of what a recruiter actually reacts to, so the cap keeps the two that
 * matter and drops the pile-on.
 */
const MAX_FLAGS_PER_LINE = 2;

function flagsFor(text: string, isBullet: boolean): PreviewFlag[] {
  const flags: PreviewFlag[] = [];
  const words = text.trim().split(/\s+/).filter(Boolean).length;

  if (isBullet) {
    if (startsWithWeakOpener(text)) flags.push("weak_opener");
    if (containsFiller(text)) flags.push("filler");
    if (!hasMetric(text)) flags.push("no_metric");
    if (words > THRESHOLDS.bulletWords.max) flags.push("too_long");
  } else {
    if (words > THRESHOLDS.paragraphWordLimit) flags.push("wall_of_text");
    if (containsFiller(text)) flags.push("filler");
  }

  return flags.slice(0, MAX_FLAGS_PER_LINE);
}

/**
 * Applies the engine's rewrites to one line of the document.
 *
 * Usually a line is rewritten whole. But a CV with no bullets is analysed
 * sentence by sentence — an unbroken paragraph is one `CVLine` and several
 * comparison entries — so a whole-line lookup finds nothing and the sheet
 * renders the original text on both sides, which reads as a broken product
 * on exactly the documents with the most to gain. When the whole line does
 * not match, each of its sentences is resolved individually and the line is
 * reassembled from the results.
 *
 * Only substitution happens here. Nothing is added that the engine did not
 * already produce for this exact text.
 */
function resolveLine(
  text: string,
  rewrites: Map<string, Rewrite>,
): { optimized: string; opportunity: string | null; matched: boolean } {
  const whole = rewrites.get(key(text));
  if (whole) {
    return {
      optimized: whole.optimized.trim() || text,
      opportunity: whole.opportunity,
      matched: true,
    };
  }

  const sentences = text.split(/(?<=[.!?؟])\s+/);
  if (sentences.length < 2) {
    return { optimized: text, opportunity: null, matched: false };
  }

  const opportunities: string[] = [];
  let matched = false;
  const rebuilt = sentences.map((sentence) => {
    const hit = rewrites.get(key(sentence));
    if (!hit) return sentence;
    matched = true;
    if (hit.opportunity) opportunities.push(hit.opportunity);
    const optimized = hit.optimized.trim() || sentence;
    // The rewriter strips terminal punctuation because it works on bullets,
    // where there is none. Reassembling a paragraph from those results
    // without restoring it runs every sentence together and produces a
    // rewrite that is harder to read than the original.
    if (/[.!?؟]$/.test(optimized)) return optimized;
    const terminal = sentence.match(/[.!?؟]+$/)?.[0] ?? "";
    return `${optimized}${terminal}`;
  });

  return {
    optimized: rebuilt.filter(Boolean).join(" ").trim() || text,
    // One prompt per line. Repeating the same ask three times because a
    // paragraph held three factless sentences is noise, not guidance.
    opportunity: opportunities[0] ?? null,
    matched,
  };
}

function sectionHeading(section: CVSection): string {
  // An empty heading is meaningful: it marks the synthetic block built from
  // prose the CV never put under a heading of its own. The UI omits the
  // heading row entirely rather than labelling it with a guess.
  if (section.order === -1) return "";
  return section.heading.trim() || section.type.replace(/_/g, " ");
}

interface Rewrite {
  optimized: string;
  section: string;
  opportunity: string | null;
}

function toBeforeSection(
  section: CVSection,
  index: number,
  rewrites: Map<string, Rewrite>,
): PreviewSection {
  const lines = section.lines
    .filter((line) => line.text.trim().length > 0)
    .slice(0, MAX_LINES_PER_SECTION)
    .map((line, lineIndex) => {
      const text = line.text.trim();
      const judged = resolveLine(text, rewrites).matched;
      const isBullet = line.isBullet || (judged && section.type === "experience");
      return {
        id: `b-${index}-${lineIndex}`,
        text,
        isBullet,
        // Only a line the engine actually deducted for carries a mark.
        flags: judged ? flagsFor(text, isBullet) : [],
      };
    });

  return { type: section.type, heading: sectionHeading(section), lines };
}

/**
 * Builds one section of the rewrite.
 *
 * A line the engine chose to rewrite is substituted; everything else — dates,
 * employer names, degrees — passes through untouched, because there is nothing
 * to improve about a fact and everything to lose by paraphrasing it.
 */
function toAfterSection(
  section: CVSection,
  index: number,
  rewrites: Map<string, Rewrite>,
): PreviewSection {
  const lines: PreviewLine[] = [];

  for (const [lineIndex, line] of section.lines.entries()) {
    const text = line.text.trim();
    if (!text) continue;
    if (lines.length >= MAX_LINES_PER_SECTION) break;

    // A summary that was entirely cliche rewrites to nothing. Falling back to
    // the original keeps the sheet honest — the opportunity beside it is what
    // says the line has to be written, rather than an empty gap implying the
    // rewrite failed.
    const { optimized, opportunity, matched } = resolveLine(text, rewrites);

    lines.push({
      id: `a-${index}-${lineIndex}`,
      text: optimized,
      isBullet: line.isBullet || (matched && section.type === "experience"),
      flags: [],
      changed: matched && materiallyDifferent(text, optimized),
      opportunity,
    });
  }

  return { type: section.type, heading: sectionHeading(section), lines };
}

/**
 * Builds the comparison from extracted CV text and the engine's rewrite list.
 *
 * Returns null when there is not enough to compare honestly — either the
 * parser could barely read the document, or the rewrite would not visibly
 * differ from the original.
 */
export function buildDocumentPreview(
  extractedText: string,
  comparison: readonly ComparisonLine[],
): DocumentPreview | null {
  const text = extractedText?.trim();
  if (!text || text.length < 200) return null;

  const doc: CVDocument = normalizeCV(text);
  if (doc.sections.length === 0) return null;

  const rewrites = new Map<string, Rewrite>();
  for (const line of comparison) {
    rewrites.set(key(line.original), {
      optimized: line.optimized,
      section: line.section,
      opportunity: line.opportunity ?? null,
    });
  }

  const ordered = [...doc.sections].sort((a, b) => a.order - b.order);

  // A CV with no recognisable headings has no sections, so walking
  // `doc.sections` alone showed the candidate a sheet containing whatever
  // fragment did get classified — and hid the single paragraph that is the
  // entire substance of their document. Those are precisely the CVs with the
  // most to gain, so the unclassified prose is shown as its own leading
  // block. It carries no heading, because the document has none: inventing
  // one would misrepresent what the parser actually found.
  const preamble = doc.lines.filter(
    (line) =>
      line.section === null &&
      line.words >= 8 &&
      !line.text.includes("@") &&
      !/https?:\/\//i.test(line.text),
  );

  const shown = (
    preamble.length > 0
      ? [
          {
            type: "summary" as SectionType,
            heading: "",
            order: -1,
            lines: preamble,
            text: preamble.map((line) => line.text).join("\n"),
          } as CVSection,
          ...ordered,
        ]
      : ordered
  ).slice(0, MAX_SECTIONS);

  const before = shown.map((section, index) =>
    toBeforeSection(section, index, rewrites),
  );

  // The rewrite is presented in the order a recruiter reads for, which is not
  // always the order the CV happens to be in.
  const afterOrdered = [...shown].sort(
    (a, b) => CANONICAL_ORDER.indexOf(a.type) - CANONICAL_ORDER.indexOf(b.type),
  );
  const after = afterOrdered.map((section, index) =>
    toAfterSection(section, index, rewrites),
  );

  // A section the CV lacks entirely is a structural gap worth showing, but
  // only as a labelled placeholder — never with invented content in it.
  const present = new Set(doc.sections.map((section) => section.type));
  for (const expected of EXPECTED_SECTIONS) {
    if (after.length >= MAX_SECTIONS + 1) break;
    if (!expected.required || present.has(expected.type)) continue;
    after.push({
      type: expected.type,
      heading: expected.type.replace(/_/g, " "),
      lines: [],
      missing: true,
    });
  }

  // The parser can pick the same string up as more than one signal — a header
  // line read as "location" often carries the email inside it. Showing it
  // twice makes the sheet look like a bug rather than a faithful rendering.
  const detail = dedupe(
    [
      doc.contact.email,
      doc.contact.phone,
      doc.contact.location,
      doc.contact.linkedin,
    ].filter((value): value is string => Boolean(value)),
  );

  // An already-strong CV produces a rewrite that barely differs. That is the
  // correct result, and also a side-by-side worth not showing at all: the
  // narrative sections carry a strong CV on their own.
  // An opportunity counts as material. A CV whose bullets are well-worded but
  // carry no outcome anywhere has a real transformation to show; it is simply
  // expressed as "here is what is missing" rather than as reworded text, and
  // suppressing the comparison for it would hide the most common weakness in
  // the whole market.
  const materialChanges = after.reduce(
    (sum, section) =>
      sum +
      section.lines.filter((line) => line.changed || line.opportunity).length,
    0,
  );
  const missingSections = after.filter((section) => section.missing).length;

  if (materialChanges < MIN_MATERIAL_CHANGES && missingSections === 0) {
    return null;
  }

  const shownLineCount = before.reduce(
    (sum, section) => sum + section.lines.length,
    0,
  );
  const totalLineCount = doc.lines.filter(
    (line) => line.text.trim().length > 0,
  ).length;

  return {
    language: doc.language,
    contact: {
      name: doc.contact.nameConfident ? doc.contact.name : null,
      detail,
    },
    before,
    after,
    // The first section proves the rewrite is real; the rest is the work.
    lockedSections: Math.max(0, after.length - 1),
    truncatedLines: Math.max(0, totalLineCount - shownLineCount),
  };
}
