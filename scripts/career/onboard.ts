/**
 * Data file in, previews generated and emailed out.
 *
 * The whole point of the pipeline is that nobody writes a CV by hand, and this
 * is the entry point that makes that true end to end: a list of people goes
 * in, and each one gets a lead, a rebuilt CV, a personal preview URL and an
 * email carrying it — with no step in between that waits for a human.
 *
 *   npx tsx --conditions=react-server --env-file=.env.local \
 *     scripts/career/onboard.ts people.json            # generate only
 *
 *   ... scripts/career/onboard.ts people.json --send   # generate and email
 *
 * ## Why `--send` is required rather than the default
 *
 * Every message this sends goes to a real professional who did not ask for
 * one, and there is no version of "mailed fifty strangers by accident" that
 * can be taken back. Generating is free and reversible; sending is neither. So
 * the default run does all the work and stops at the door, prints exactly who
 * *would* be emailed, and one explicit flag opens it.
 *
 * That is the only friction in the flow, and it buys the ability to read the
 * output before it becomes irreversible.
 *
 * ## The input
 *
 * A JSON array. `email` is required — a person with no address cannot be sent
 * anything, and inventing one from a LinkedIn slug is exactly the guessing the
 * rest of the product refuses to do. Everything else is optional, but a run
 * needs *something* to build a profile from: `linkedinUrl`, `profileText` or
 * `cvText`.
 *
 *   [
 *     {
 *       "name": "Khalid Al-Mutairi",
 *       "email": "khalid@example.com",
 *       "linkedinUrl": "https://linkedin.com/in/khalid-mutairi",
 *       "profileText": "<pasted LinkedIn profile, or leave out>",
 *       "cvText": "<extracted CV text, or leave out>",
 *       "locale": "en",
 *       "targetRole": "Operations Director"
 *     }
 *   ]
 *
 * A person whose profile cannot be resolved, or whose rewrite fails its
 * grounding gate, is reported and skipped. The run continues: one bad row must
 * not stop the other forty-nine.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { z } from "zod";

import { deliverPreview } from "../../src/lib/career/deliver";
import { displayNameFromSlug, parseLinkedInProfile } from "../../src/lib/career/linkedin";
import { generateCareerPreview } from "../../src/lib/career/pipeline";
import { outreachSenderName } from "../../src/lib/career/sender";
import {
  createOrGetCareerLead,
  getLatestPreviewForLead,
} from "../../src/lib/career/repository";
import { updateLead } from "../../src/lib/crm/repository";

const personSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    email: z.string().trim().email(),
    linkedinUrl: z.string().trim().optional(),
    profileText: z.string().optional(),
    cvText: z.string().optional(),
    locale: z.enum(["en", "ar"]).default("en"),
    targetRole: z.string().trim().optional(),
    notes: z.string().trim().optional(),
  })
  .refine(
    (person) =>
      Boolean(person.linkedinUrl?.trim() || person.profileText?.trim() || person.cvText?.trim()),
    { message: "needs one of linkedinUrl, profileText or cvText to build a profile from" },
  );

type Person = z.infer<typeof personSchema>;

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const send = args.includes("--send");
const senderName = outreachSenderName();

if (!file) {
  console.error(
    "usage: onboard.ts <people.json> [--send]\n" +
      "Without --send, previews are generated and nothing is emailed.",
  );
  process.exit(1);
}

function loadPeople(path: string): Person[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolve(path), "utf8"));
  } catch (error) {
    console.error(
      `Could not read ${path}: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  }

  const parsed = z.array(personSchema).safeParse(raw);
  if (!parsed.success) {
    console.error("The input file is not valid:");
    for (const issue of parsed.error.issues.slice(0, 10)) {
      console.error(`  [${issue.path.join(".")}] ${issue.message}`);
    }
    process.exit(1);
  }
  return parsed.data;
}

interface Row {
  who: string;
  status: "sent" | "ready" | "held" | "failed" | "skipped";
  detail: string;
  url: string | null;
}

async function onboard(person: Person): Promise<Row> {
  const who = `${person.name ?? "(unnamed)"} <${person.email}>`;

  const ref = person.linkedinUrl ? parseLinkedInProfile(person.linkedinUrl) : null;
  if (person.linkedinUrl && !ref) {
    return {
      who,
      status: "failed",
      detail: "linkedinUrl is not a linkedin.com/in/… profile URL",
      url: null,
    };
  }

  /*
   * A supplied name is a fact; a slug-derived one is a placeholder.
   *
   * `nameConfirmed` follows that distinction, and the rest of the product
   * reads it: an unconfirmed name is never used to greet anybody, in the
   * preview or in the email. Getting somebody's name wrong in a cold message
   * is the single mistake that proves nobody looked.
   */
  const supplied = person.name?.trim() || null;
  const derived = ref ? displayNameFromSlug(ref.slug) : null;

  const { leadId, existing } = await createOrGetCareerLead({
    name: supplied ?? derived ?? "Career lead",
    email: person.email,
    linkedinUrl: ref?.url ?? null,
    linkedinSlug: ref?.slug ?? null,
    targetRole: person.targetRole ?? null,
    localePref: person.locale,
    source: "onboard_batch",
    adminNotes: person.notes ?? null,
  });

  // A returning lead may arrive with details worth keeping, and an address
  // supplied now must reach the record even if the lead predates it.
  if (existing) {
    await updateLead(leadId, {
      email: person.email,
      ...(person.targetRole ? { targetRole: person.targetRole } : {}),
    });
  }

  const previous = await getLatestPreviewForLead(leadId);

  const result = await generateCareerPreview({
    leadId,
    previewId: previous?.id ?? null,
    linkedinUrl: ref?.url ?? null,
    linkedinSlug: ref?.slug ?? null,
    pastedProfileText: person.profileText?.trim() || null,
    cvText: person.cvText?.trim() || null,
    locale: person.locale,
    source: "onboard_batch",
    senderName,
    known: {
      name: supplied ?? derived,
      nameConfirmed: Boolean(supplied),
      targetRole: person.targetRole ?? null,
    },
  });

  if (!result.ok || !result.preview) {
    return { who, status: "failed", detail: result.message, url: null };
  }

  const url = result.previewUrl;

  // Held for review by the quality gate. Reported rather than mailed — this is
  // the guard the whole grounding pipeline exists to feed.
  if (result.preview.status !== "ready") {
    return { who, status: "held", detail: result.message, url };
  }

  if (!send) {
    return { who, status: "ready", detail: "generated; not sent (no --send)", url };
  }

  const delivery = await deliverPreview({
    previewId: result.preview.id,
    senderName,
  });

  return {
    who,
    status: delivery.sent ? "sent" : "skipped",
    detail: delivery.detail,
    url,
  };
}

async function main() {
  const people = loadPeople(file!);

  console.log(
    `${people.length} ${people.length === 1 ? "person" : "people"} · ` +
      (send ? "GENERATING AND SENDING" : "generating only — pass --send to email"),
  );
  if (send && !process.env.RESEND_API_KEY?.trim()) {
    console.log(
      "\n  ! RESEND_API_KEY is not set, so nothing will actually be emailed.\n" +
        "    Every send will record as skipped.",
    );
  }
  console.log("");

  const rows: Row[] = [];

  /*
   * One at a time, deliberately.
   *
   * The pipeline makes model calls per bullet and the provider has a send
   * rate limit; running a batch concurrently is how a fifty-person run turns
   * into a rate-limit rejection halfway through with no record of where it
   * stopped. Sequential is slower and finishes.
   */
  for (const [index, person] of people.entries()) {
    process.stdout.write(`  [${index + 1}/${people.length}] ${person.email} … `);
    try {
      const row = await onboard(person);
      rows.push(row);
      console.log(`${row.status}${row.url ? ` · ${row.url}` : ""}`);
      if (row.status === "failed" || row.status === "held" || row.status === "skipped") {
        console.log(`        ${row.detail}`);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown error";
      rows.push({ who: person.email, status: "failed", detail, url: null });
      console.log(`failed\n        ${detail}`);
    }
  }

  const count = (status: Row["status"]) =>
    rows.filter((row) => row.status === status).length;

  console.log("\n" + "-".repeat(60));
  console.log(
    `sent ${count("sent")} · ready ${count("ready")} · held ${count("held")} · ` +
      `skipped ${count("skipped")} · failed ${count("failed")}`,
  );

  const held = rows.filter((row) => row.status === "held");
  if (held.length > 0) {
    console.log(
      `\n${held.length} held for review — the grounding gate flagged something.` +
        "\nOpen them in /admin/leads, and they can be sent from there once checked.",
    );
  }

  // A run where nothing worked exits non-zero so a scheduler notices.
  if (rows.length > 0 && count("failed") === rows.length) process.exit(1);
}

void main();
