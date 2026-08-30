import type { CareerProfile } from "../profile";

/**
 * The date line for a role, as a CV would print it.
 *
 * `rawDateText` cannot be trusted on its own. The LinkedIn paste cleaner
 * rebuilds each role header as `Title — Employer — Dates`, and that whole
 * line is what lands in the field — so printing it verbatim produced a CV
 * reading "Senior Software Engineer — Riyad Bank — Jan 2019 - Present" in the
 * date column.
 *
 * So: take the trailing segment when the header was rebuilt, keep it only if
 * it actually looks like a date, and otherwise construct one from the parsed
 * years. The person's own month names survive when they exist, and nothing is
 * invented when they do not.
 */

/** The separator the paste cleaner joins header parts with. */
const HEADER_SEPARATOR = /\s+—\s+/;

const LOOKS_LIKE_DATE =
  /(?:\b(?:19|20)\d{2}\b|present|current|حالي|الآن|حتى الآن)/i;

function presentLabel(language: "en" | "ar"): string {
  return language === "ar" ? "حتى الآن" : "Present";
}

export function roleDateText(
  role: Pick<
    CareerProfile["experience"][number],
    "rawDateText" | "startYear" | "endYear" | "isCurrent"
  >,
  language: "en" | "ar" = "en",
): string | null {
  const raw = role.rawDateText?.trim();

  if (raw) {
    const segments = raw.split(HEADER_SEPARATOR).map((part) => part.trim());
    const candidate = segments[segments.length - 1] ?? "";

    // A date segment is short and carries a year or a "present" marker. The
    // length bound is what stops a one-segment header — a role with no
    // employer parsed — from being printed as its own date.
    if (
      candidate.length > 0 &&
      candidate.length <= 40 &&
      LOOKS_LIKE_DATE.test(candidate)
    ) {
      return candidate;
    }
  }

  if (role.startYear === null) return null;
  if (role.isCurrent) return `${role.startYear} — ${presentLabel(language)}`;
  if (role.endYear === null || role.endYear === role.startYear) {
    return String(role.startYear);
  }
  return `${role.startYear} — ${role.endYear}`;
}
