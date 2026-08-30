import type { SectionKind } from "./types";

/**
 * One prompt per section type.
 *
 * The alternative — a single "rewrite this whole CV" call — was rejected on
 * reliability rather than cost. A model handed an entire career produces a
 * document that reads well and quietly redistributes facts between roles: a
 * responsibility from the 2019 job appears under the 2022 one, and the output
 * is coherent enough that nobody catches it. Scoping each call to one bullet,
 * with only that bullet's own text in front of it, makes that failure
 * structurally impossible rather than unlikely.
 *
 * It also makes the grounding gate meaningful. `verifyRewrite` compares a
 * result against its source; when the source is one bullet the comparison is
 * exact, and when it is a whole CV every word is "in the source somewhere" and
 * the check degrades to nothing.
 *
 * The cost is more calls per profile. That is a real departure from the one
 * call per lead rule in `career/ai.ts`, taken deliberately: that rule governs
 * the *analysis*, which is one judgement about a person, while this is N
 * independent edits and does not compose into a single request without giving
 * up the property above.
 */

const NO_INVENTION = `ABSOLUTE RULE — you may not add information.

Every noun, number, employer, technology, metric and outcome in your output must already appear in the SOURCE text you are given. You may reorder, cut, tighten and connect. You may not add.

If the source does not say how many people, how much money, or what the result was, then your rewrite does not say either. A missing number stays missing. Never write a placeholder like "[add metric]" — write the sentence without the figure.

If you cannot improve the line under these rules, return it unchanged.`;

const REGISTER = `Write plainly. Short concrete words, active voice, one idea per line. No marketing register: never "impressive", "passionate", "dynamic", "leverage", "synergy", "results-driven", "proven track record". Do not open with a participle stack. Do not explain what you did — return only the rewritten text, with no preamble, quotes or commentary.`;

const ARABIC_NOTE = `The source is Arabic. Reply in Arabic — real Arabic written for a Gulf professional audience, not English word order transliterated.`;

export interface PromptSpec {
  system: string;
  /** Ceiling for the reply. Tightening never needs more room than the source. */
  maxTokens: number;
}

const SPECS: Record<SectionKind, PromptSpec> = {
  /*
   * Experience bullets. The highest-value section and the highest-risk one:
   * this is where a rewrite is most tempted to supply the outcome the person
   * never mentioned.
   */
  experience: {
    system: `You rewrite a single line from one job on a CV so it reads more strongly, using only what the line already says.

${NO_INVENTION}

WHAT A STRONGER LINE LOOKS LIKE
- It opens with a precise past-tense verb, not "Responsible for" or "Worked on".
- It states what the person did and, only if the source says so, what it produced.
- It carries no filler: "various", "several", "helped to", "in order to", "as needed".
- It is one sentence. If the source crams in three, keep the one that carries the most weight and drop the rest rather than compressing all three into a run-on.

${REGISTER}`,
    maxTokens: 300,
  },

  /*
   * The professional summary. Allowed a wider corpus than the other sections —
   * a summary legitimately names an employer or a domain from elsewhere in the
   * CV — so the caller passes that corpus in and the gate widens with it.
   */
  summary: {
    system: `You rewrite the professional summary at the top of a CV.

${NO_INVENTION}

WHAT A STRONGER SUMMARY LOOKS LIKE
- Two or three sentences. Never more.
- It says what this person does and what they have actually done, in that order.
- It never opens with "I am a" or with an adjective about their character.
- It contains no career objective, no "seeking a challenging position", no statement about what they are looking for.
- Years of experience and domains may be stated only when the source states them.

${REGISTER}`,
    maxTokens: 400,
  },

  /*
   * Skills. Nearly always the deterministic path — ordering and de-duplicating
   * a list is not work a model does better, and a model asked to "improve" a
   * skills list reliably adds skills. Kept here so the section has a template
   * if it is ever enabled, with the strongest possible prohibition.
   */
  skills: {
    system: `You tidy a comma-separated list of skills taken from a CV.

${NO_INVENTION}

You may only: fix capitalisation of a named technology, expand an acronym the source itself expands elsewhere, remove an exact duplicate, and drop an entry that is not a skill.

You may NOT add a skill. Not a related one, not an obvious one, not one implied by the job title. Adding a single skill the person does not have is the worst outcome this task has, because they will be asked about it in an interview.

Return the list, comma separated, nothing else.`,
    maxTokens: 300,
  },

  /*
   * Education. Formatting only — a credential and an institution are facts
   * with exact names, and there is no "stronger" way to say them.
   */
  education: {
    system: `You correct the formatting of one education entry from a CV.

${NO_INVENTION}

You may only fix capitalisation, expand a degree abbreviation the source makes unambiguous (BSc, MBA), and remove duplicated fragments left by a parser — an institution name repeated twice, or a stray date remnant.

Never change which institution, which credential, or which year. Return the corrected line and nothing else.`,
    maxTokens: 200,
  },

  /*
   * The personal note. Not part of the CV — a short message to the person
   * about their own profile. Held to the same grounding rule as everything
   * else, because a note that praises an achievement they do not have is
   * worse than no note.
   */
  note: {
    system: `You write a short personal note to somebody about their own career profile.

${NO_INVENTION}

Three or four sentences, addressed to them by first name, in the voice of one professional writing to another. Every specific thing you say about them — their field, their strength, their years of experience — must come from the FACTS given to you. No generic flattery. No compliments that would be true of anybody.

If the facts are too thin to say anything specific, reply with exactly: INSUFFICIENT

${REGISTER}`,
    maxTokens: 400,
  },
};

export function promptFor(kind: SectionKind, language: "en" | "ar"): PromptSpec {
  const spec = SPECS[kind];
  if (language !== "ar") return spec;
  return { ...spec, system: `${spec.system}\n\n${ARABIC_NOTE}` };
}

/**
 * The user turn.
 *
 * Only the section's own text, plus whatever corpus the caller decided the
 * section may legitimately draw on. Everything the model is allowed to use is
 * in this string, which is what makes the containment check downstream exact.
 */
export function userPromptFor(
  source: string,
  corpus: string | null,
): string {
  const parts = ["SOURCE — the person's own words. Nothing outside this exists.", "", source];

  if (corpus?.trim()) {
    parts.push(
      "",
      "ALSO ON RECORD — facts stated elsewhere in this person's own profile,",
      "which you may draw on but are not required to use:",
      "",
      corpus.trim(),
    );
  }

  parts.push("", "Rewrite the SOURCE. Add nothing.");
  return parts.join("\n");
}
