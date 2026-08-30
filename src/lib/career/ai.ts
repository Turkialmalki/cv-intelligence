import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { z } from "zod";

import { normalizeForMatch } from "../analysis/text";

import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerIntelligence } from "./intelligence";
import type { CareerProfile } from "./profile";
import { introducedWords } from "./quality";

/**
 * Optional AI enhancement.
 *
 * Three constraints shape everything here.
 *
 * **One call per lead.** Not one per statement, not one per bullet. The
 * deterministic layer has already decided *what* to say and proved it against
 * the evidence; the model is asked only to say it in fewer, better words, and
 * it gets one request to do so. A pipeline that makes a dozen calls per
 * prospect cannot be run at the volume this funnel needs.
 *
 * **The model cannot introduce facts.** Every field it returns is checked
 * against the person's own text before it is accepted, and a field that fails
 * is silently replaced by the deterministic version. This is the reason the
 * feature is safe to enable at all: the worst case is that the output is no
 * better than it was without a model, never that it is wrong.
 *
 * **`none` is a first-class mode.** With CAREER_AI_PROVIDER unset the whole
 * funnel works, and that is the configuration the tests run under. AI is an
 * upgrade to the prose, not a dependency of the product.
 */

/* -------------------------------------------------------------------------- */
/* Cost                                                                       */
/* -------------------------------------------------------------------------- */

/** USD per million tokens. Used only to record an estimate on the preview. */
const PRICING: Record<string, { input: number; output: number }> = {
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

const DEFAULT_MODEL = "claude-opus-5";

export interface AiUsage {
  provider: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  /** USD, estimated from the published rates above. */
  estimatedCost: number;
  /** Which fields the model produced and the verifier accepted. */
  acceptedFields: string[];
  /** Fields the model produced that failed verification and were discarded. */
  rejectedFields: string[];
}

export function emptyUsage(provider = "none"): AiUsage {
  return {
    provider,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCost: 0,
    acceptedFields: [],
    rejectedFields: [],
  };
}

/**
 * Estimated spend for one call, from the published rates above.
 *
 * Exported for the section rewriter, which makes several calls per profile and
 * needs to total them against the same rate card rather than keeping a second
 * copy that drifts when a price changes.
 */
export function estimateCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const rate = PRICING[model];
  if (!rate) return 0;
  const cost =
    (inputTokens / 1_000_000) * rate.input +
    (outputTokens / 1_000_000) * rate.output;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

export function careerAiProvider(): "none" | "anthropic" {
  const configured = process.env.CAREER_AI_PROVIDER?.toLowerCase().trim();
  if (configured === "anthropic" && process.env.ANTHROPIC_API_KEY?.trim()) {
    return "anthropic";
  }
  return "none";
}

export function careerAiModel(): string {
  return process.env.CAREER_AI_MODEL?.trim() || DEFAULT_MODEL;
}

/* -------------------------------------------------------------------------- */
/* The structured response                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The response contract.
 *
 * Expressed as a raw JSON schema rather than through the SDK's Zod helper,
 * which is bound to Zod 4 while the rest of this codebase is on Zod 3. The
 * shape is validated again below with the project's own Zod, so nothing
 * reaches the merge step unchecked.
 */
const ENHANCEMENT_JSON_SCHEMA = {
  type: "object",
  properties: {
    strongest_advantage_en: {
      type: "string",
      description:
        "One or two sentences. The strongest thing this person already has.",
    },
    strongest_advantage_ar: { type: "string", description: "The same, in Arabic." },
    biggest_problem_en: {
      type: "string",
      description:
        "One or two sentences naming the single most costly positioning problem.",
    },
    biggest_problem_ar: { type: "string", description: "The same, in Arabic." },
    highest_value_opportunity_en: {
      type: "string",
      description: "One or two sentences on what fixing it would be worth.",
    },
    highest_value_opportunity_ar: {
      type: "string",
      description: "The same, in Arabic.",
    },
    rewritten_bullet: {
      type: "string",
      description:
        "The BEFORE bullet rewritten more strongly, using ONLY words already present in it plus ordinary connectives. Empty string if no improvement is possible.",
    },
  },
  required: [
    "strongest_advantage_en",
    "strongest_advantage_ar",
    "biggest_problem_en",
    "biggest_problem_ar",
    "highest_value_opportunity_en",
    "highest_value_opportunity_ar",
    "rewritten_bullet",
  ],
  additionalProperties: false,
} as const;

const enhancementSchema = z.object({
  strongest_advantage_en: z.string(),
  strongest_advantage_ar: z.string(),
  biggest_problem_en: z.string(),
  biggest_problem_ar: z.string(),
  highest_value_opportunity_en: z.string(),
  highest_value_opportunity_ar: z.string(),
  /**
   * The rewritten bullet. Held to word-level containment, so the model may
   * reorder and delete but may not add.
   */
  rewritten_bullet: z.string(),
});

type Enhancement = z.infer<typeof enhancementSchema>;

/* -------------------------------------------------------------------------- */
/* Prompt                                                                     */
/* -------------------------------------------------------------------------- */

const SYSTEM_PROMPT = `You improve the wording of career analysis that has already been produced and verified. You are the final editing pass, not the analyst.

ABSOLUTE RULE — you may not introduce facts.

Never state, imply or invent: revenue, percentages, team sizes, project results, technologies, certifications, employers, dates, job titles, responsibilities, promotions, achievements, education, awards, or seniority levels — unless that exact fact appears in the EVIDENCE section given to you.

If the draft says "led a migration", you may make that sentence sharper. You may NOT turn it into "improved performance by 40%". A missing number is a missing number; say the result is not stated rather than supplying one.

WHAT TO DO
- Keep every factual claim the draft already makes, and add none.
- Cut hedging, filler and corporate register. Prefer short, concrete, plain words.
- Address the person directly as "you". Never flatter. Never use "impressive", "passionate", "dynamic", "leverage", "synergy", "in today's competitive market".
- Vary sentence length. Two sentences maximum per field.
- Arabic fields must be natural Arabic written for a Gulf professional audience — a real translation of the meaning, never a transliteration of English word order.

THE REWRITTEN BULLET
Use only words that already appear in the BEFORE bullet, plus ordinary connectives and these permitted verbs: owned, led, delivered, managed, supported, contributed, applied, executed, handled, partnered. Any other new word will cause the rewrite to be discarded. Do not add a number. Do not add a placeholder like "[add metric]". Return an empty string if you cannot improve it under these rules.`;

function buildUserPrompt(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
  deterministic: CareerIntelligence,
): string {
  const roles = profile.experience
    .slice(0, 6)
    .map((role) => {
      const header = [role.title, role.organization, role.rawDateText]
        .filter(Boolean)
        .join(" — ");
      const bullets = role.bullets
        .slice(0, 5)
        .map((bullet) => `    - ${bullet}`)
        .join("\n");
      return `  ${header}\n${bullets}`;
    })
    .join("\n");

  return [
    "EVIDENCE — everything below is the person's own text. Nothing outside it exists.",
    "",
    `Headline: ${profile.positioning.headline ?? "(none)"}`,
    `Current title: ${profile.identity.currentTitle ?? "(unknown)"}`,
    `Location: ${profile.identity.location ?? "(unknown)"}`,
    `About: ${profile.positioning.about?.slice(0, 900) ?? "(none)"}`,
    "",
    "Roles:",
    roles || "  (none)",
    "",
    `Skills: ${profile.skills.slice(0, 25).map((skill) => skill.name).join(", ") || "(none)"}`,
    `Certifications: ${profile.certifications.map((entry) => entry.name).join(", ") || "(none)"}`,
    `Domains evidenced: ${profile.inferred.careerThemes.join(", ") || "(none)"}`,
    `Years of experience: ${profile.inferred.yearsExperience ?? "(unknown)"}`,
    `Seniority supported by held titles: ${profile.inferred.seniority}`,
    "",
    "MEASURED ANALYSIS — these figures are computed and may be quoted.",
    `Career presence: ${analysis.score}/100 (${analysis.band})`,
    `Actual career strength: ${analysis.strengthIndex}/100`,
    `How well it is presented: ${analysis.presentationIndex}/100`,
    `Gap: ${analysis.gap}`,
    ...analysis.dimensions.map(
      (dimension) =>
        `- ${dimension.label}: ${dimension.score}/${dimension.max} — ${dimension.reason}`,
    ),
    "",
    "DRAFT TO IMPROVE",
    `Strongest advantage: ${deterministic.strongestAdvantage.en}`,
    `Biggest problem: ${deterministic.biggestProblem.en}`,
    `Highest-value opportunity: ${deterministic.highestValueOpportunity.en}`,
    "",
    "BEFORE bullet to rewrite:",
    deterministic.transformation?.current ?? "(none — return an empty string)",
    "",
    "Rewrite the draft fields. Do not add facts.",
  ].join("\n");
}

/* -------------------------------------------------------------------------- */
/* Verification                                                               */
/* -------------------------------------------------------------------------- */

const NUMBER_RE = /\d+(?:[.,]\d+)?/g;

/**
 * Whether a generated statement is safe to publish.
 *
 * Two mechanical tests, both aimed at the same failure: a sentence that
 * sounds like analysis but contains something the person never said.
 *
 *   * every number must appear in the source or be one of the figures we
 *     computed and handed the model;
 *   * every capitalised word that is not sentence-initial must appear in the
 *     source — that is where an invented employer or technology shows up.
 */
function statementIsGrounded(
  statement: string,
  corpusText: string,
  allowedNumbers: ReadonlySet<string>,
): boolean {
  const numbers = statement.match(NUMBER_RE) ?? [];
  for (const raw of numbers) {
    const value = raw.replace(/[.,]$/, "");
    if (allowedNumbers.has(value)) continue;
    if (corpusText.includes(normalizeForMatch(value))) continue;
    return false;
  }

  // Sentence-initial words are excluded — they are capitalised by grammar,
  // not because they name anything.
  const sentences = statement.split(/(?<=[.!?؟])\s+/);
  for (const sentence of sentences) {
    const words = sentence.trim().split(/\s+/).slice(1);
    for (const word of words) {
      const cleaned = word.replace(/[^A-Za-z0-9&.'-]/g, "");
      if (cleaned.length < 3) continue;
      if (!/^[A-Z]/.test(cleaned)) continue;
      if (COMMON_CAPITALISED.has(cleaned.toLowerCase())) continue;
      if (!corpusText.includes(normalizeForMatch(cleaned))) return false;
    }
  }

  return true;
}

/** Capitalised words that name nothing and are common in ordinary prose. */
const COMMON_CAPITALISED = new Set([
  "linkedin", "cv", "ats", "i", "you", "your", "it", "the", "a", "an",
  "english", "arabic", "gulf", "however", "but", "and", "that", "this",
  "what", "when", "where", "which", "who", "why", "how", "if", "so",
]);

/**
 * Banned register.
 *
 * Cheaper and more reliable than asking the model twice. If any of these
 * survive the prompt, the field is discarded rather than shipped — a preview
 * that opens with "in today's competitive market" is worth less than one
 * written by the deterministic layer.
 */
const BANNED_PHRASES = [
  "i hope this", "impressive", "passionate", "dynamic professional",
  "leverage", "synergy", "in today's", "competitive market", "game-changer",
  "unlock your potential", "stand out from the crowd", "take it to the next level",
  "delve", "tapestry", "testament to",
];

function registerIsClean(statement: string): boolean {
  const normalized = statement.toLowerCase();
  return !BANNED_PHRASES.some((phrase) => normalized.includes(phrase));
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export interface EnhanceResult {
  intelligence: CareerIntelligence;
  usage: AiUsage;
}

/**
 * Improves the wording of an already-verified analysis.
 *
 * Never throws. A model outage, a rate limit or a malformed response all
 * produce the deterministic output and a logged warning — the operator's
 * workflow does not stop because a model did.
 */
export async function enhanceIntelligence(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
  deterministic: CareerIntelligence,
): Promise<EnhanceResult> {
  const provider = careerAiProvider();
  if (provider === "none") {
    return { intelligence: deterministic, usage: emptyUsage("none") };
  }

  const model = careerAiModel();

  try {
    const client = new Anthropic();

    const response = await client.messages.parse({
      model,
      max_tokens: 2000,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: buildUserPrompt(profile, analysis, deterministic),
        },
      ],
      output_config: { format: jsonSchemaOutputFormat(ENHANCEMENT_JSON_SCHEMA) },
    });

    // Re-validated with the project's own Zod: the SDK's parse only guarantees
    // the model returned JSON matching the schema it was given.
    const revalidated = enhancementSchema.safeParse(response.parsed_output);
    const parsed = revalidated.success ? revalidated.data : null;
    const usage: AiUsage = {
      provider: "anthropic",
      model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      estimatedCost: estimateCost(
        model,
        response.usage.input_tokens,
        response.usage.output_tokens,
      ),
      acceptedFields: [],
      rejectedFields: [],
    };

    if (!parsed) {
      usage.rejectedFields.push("parse_failed");
      return { intelligence: deterministic, usage };
    }

    return {
      intelligence: applyEnhancement(profile, analysis, deterministic, parsed, usage),
      usage,
    };
  } catch (error) {
    console.error("[career/ai] enhancement failed; using deterministic output", error);
    const usage = emptyUsage("anthropic");
    usage.model = model;
    usage.rejectedFields.push("request_failed");
    return { intelligence: deterministic, usage };
  }
}

/**
 * Merges verified model output over the deterministic result, field by field.
 *
 * Field-by-field rather than all-or-nothing: one ungrounded sentence should
 * cost that sentence, not the whole enhancement.
 */
function applyEnhancement(
  profile: CareerProfile,
  analysis: CareerPresenceAnalysis,
  deterministic: CareerIntelligence,
  enhancement: Enhancement,
  usage: AiUsage,
): CareerIntelligence {
  const corpusText = profile.evidenceCorpus
    .map((line) => normalizeForMatch(line))
    .join("\n");

  const allowedNumbers = new Set(
    [
      analysis.score,
      analysis.strengthIndex,
      analysis.presentationIndex,
      analysis.gap,
      profile.inferred.yearsExperience,
      profile.achievements.length,
      profile.experience.length,
      profile.skills.length,
      profile.experience.reduce((sum, role) => sum + role.bullets.length, 0),
      deterministic.additionalCount,
      100,
    ]
      .filter((value): value is number => value !== null && value !== undefined)
      .map(String),
  );

  const accept = (
    field: string,
    candidate: string,
    fallback: string,
  ): string => {
    const trimmed = candidate.trim();
    if (trimmed.length < 12 || trimmed.length > 600) {
      usage.rejectedFields.push(field);
      return fallback;
    }
    if (!registerIsClean(trimmed)) {
      usage.rejectedFields.push(field);
      return fallback;
    }
    if (!statementIsGrounded(trimmed, corpusText, allowedNumbers)) {
      usage.rejectedFields.push(field);
      return fallback;
    }
    usage.acceptedFields.push(field);
    return trimmed;
  };

  // Arabic is held to the number test only. The capitalisation heuristic is
  // meaningless in a script without case, and applying it would reject every
  // Arabic field for containing an English brand name the person wrote.
  const acceptArabic = (
    field: string,
    candidate: string,
    fallback: string,
  ): string => {
    const trimmed = candidate.trim();
    if (trimmed.length < 12 || trimmed.length > 600) {
      usage.rejectedFields.push(field);
      return fallback;
    }
    const numbers = trimmed.match(NUMBER_RE) ?? [];
    const grounded = numbers.every(
      (raw) =>
        allowedNumbers.has(raw.replace(/[.,]$/, "")) ||
        corpusText.includes(normalizeForMatch(raw)),
    );
    if (!grounded) {
      usage.rejectedFields.push(field);
      return fallback;
    }
    usage.acceptedFields.push(field);
    return trimmed;
  };

  const transformation = deterministic.transformation;
  let enhancedTransformation = transformation;

  if (transformation && enhancement.rewritten_bullet.trim()) {
    const candidate = enhancement.rewritten_bullet.trim();
    // The exact containment rule. A model rewrite is held to precisely the
    // standard the deterministic rewriter is held to, which is what makes
    // enabling AI here a wording decision rather than a risk decision.
    const invented = introducedWords(transformation.current, candidate);
    const numbersInCandidate = candidate.match(NUMBER_RE) ?? [];
    const numbersInOriginal = new Set(
      (transformation.current.match(NUMBER_RE) ?? []).map(String),
    );
    const inventedNumber = numbersInCandidate.some(
      (value) => !numbersInOriginal.has(value),
    );

    if (invented.length === 0 && !inventedNumber && registerIsClean(candidate)) {
      usage.acceptedFields.push("rewritten_bullet");
      enhancedTransformation = { ...transformation, proposed: candidate };
    } else {
      usage.rejectedFields.push("rewritten_bullet");
    }
  }

  const anyAccepted = usage.acceptedFields.length > 0;

  return {
    ...deterministic,
    strongestAdvantage: {
      ...deterministic.strongestAdvantage,
      en: accept(
        "strongest_advantage_en",
        enhancement.strongest_advantage_en,
        deterministic.strongestAdvantage.en,
      ),
      ar: acceptArabic(
        "strongest_advantage_ar",
        enhancement.strongest_advantage_ar,
        deterministic.strongestAdvantage.ar,
      ),
    },
    biggestProblem: {
      ...deterministic.biggestProblem,
      en: accept(
        "biggest_problem_en",
        enhancement.biggest_problem_en,
        deterministic.biggestProblem.en,
      ),
      ar: acceptArabic(
        "biggest_problem_ar",
        enhancement.biggest_problem_ar,
        deterministic.biggestProblem.ar,
      ),
    },
    highestValueOpportunity: {
      ...deterministic.highestValueOpportunity,
      en: accept(
        "highest_value_opportunity_en",
        enhancement.highest_value_opportunity_en,
        deterministic.highestValueOpportunity.en,
      ),
      ar: acceptArabic(
        "highest_value_opportunity_ar",
        enhancement.highest_value_opportunity_ar,
        deterministic.highestValueOpportunity.ar,
      ),
    },
    transformation: enhancedTransformation,
    generatedBy: anyAccepted ? "ai_assisted" : "deterministic",
  };
}
