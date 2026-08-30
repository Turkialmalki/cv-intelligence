import { NextResponse } from "next/server";
import { z } from "zod";

import { UPLOAD_LIMITS } from "@/lib/analysis/config";
import { displayNameFromSlug, parseLinkedInProfile } from "@/lib/career/linkedin";
import { generateCareerPreview } from "@/lib/career/pipeline";
import { createOrGetCareerLead } from "@/lib/career/repository";
import {
  FileTooLargeError,
  UnsupportedFileError,
  conditionMessage,
  parseDocument,
} from "@/lib/parsing";
import { checkRateLimit, getClientIdentifier } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The public self-serve entry point.
 *
 * Someone arriving from a LinkedIn post analyses themselves. This is the one
 * acquisition path that is unambiguously consented to — the person is
 * handing over their own material, about themselves, deliberately — which is
 * why it needs no compliance caveats at all and why it is the path worth
 * driving traffic to.
 *
 * Tighter limits than the admin flow: this is reachable by anyone, and each
 * request runs a full pipeline.
 */

const bodySchema = z.object({
  name: z.string().trim().max(120).optional(),
  email: z.string().trim().max(200).optional(),
  linkedinUrl: z.string().trim().max(400).optional(),
  profileText: z.string().max(120_000).optional(),
  targetRole: z.string().trim().max(160).optional(),
  locale: z.enum(["en", "ar"]).default("en"),
});

function fail(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  const limit = checkRateLimit(`career-request:${getClientIdentifier(request)}`, {
    max: 4,
    windowMs: 60 * 60 * 1000,
  });
  if (!limit.allowed) {
    return fail(
      "RATE_LIMITED",
      "You've reached the limit for now. Try again in an hour.",
      429,
    );
  }

  const contentType = request.headers.get("content-type") ?? "";

  let fields: z.infer<typeof bodySchema>;
  let cvText: string | null = null;
  let cvPageCount: number | null = null;

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();

      fields = bodySchema.parse({
        name: str(formData.get("name")),
        email: str(formData.get("email")),
        linkedinUrl: str(formData.get("linkedinUrl")),
        profileText: str(formData.get("profileText")),
        targetRole: str(formData.get("targetRole")),
        locale: formData.get("locale") === "ar" ? "ar" : "en",
      });

      const file = formData.get("cv");
      if (file instanceof File && file.size > 0) {
        if (file.size > UPLOAD_LIMITS.maxBytes) {
          return fail("FILE_TOO_LARGE", "That file is too large.", 413);
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = await parseDocument(buffer, file.name, file.type);

        if (parsed.condition !== "ok") {
          return fail(
            "UNREADABLE",
            conditionMessage(parsed.condition) ??
              "We couldn't read any text from that file. It's probably a scan.",
            422,
          );
        }
        cvText = parsed.text;
        cvPageCount = parsed.pageCount;
      }
    } else {
      fields = bodySchema.parse(await request.json());
    }
  } catch (error) {
    if (error instanceof FileTooLargeError) {
      return fail("FILE_TOO_LARGE", error.message, 413);
    }
    if (error instanceof UnsupportedFileError) {
      return fail("UNSUPPORTED_FILE", error.message, 415);
    }
    return fail("VALIDATION_FAILED", "Please check what you entered.", 400);
  }

  const profileText = fields.profileText?.trim() ?? "";

  // Something to analyse is required. A URL on its own cannot be resolved —
  // LinkedIn's APIs do not return a member's profile to a third party — and
  // saying so here as a plain requirement is better than accepting the
  // request and producing an empty preview.
  if (!cvText && profileText.length < 80) {
    return fail(
      "NOT_ENOUGH_INFORMATION",
      "Paste your profile text or upload your CV so there's something to analyse.",
      422,
    );
  }

  const ref = fields.linkedinUrl ? parseLinkedInProfile(fields.linkedinUrl) : null;
  const name = fields.name?.trim() || (ref ? displayNameFromSlug(ref.slug) : null);

  try {
    const { leadId } = await createOrGetCareerLead({
      name: name ?? "Career preview",
      email: fields.email?.trim() ?? "",
      linkedinUrl: ref?.url ?? null,
      linkedinSlug: ref?.slug ?? null,
      targetRole: fields.targetRole?.trim() || null,
      localePref: fields.locale,
      source: "career_self_serve",
      adminNotes: null,
    });

    const result = await generateCareerPreview({
      leadId,
      linkedinUrl: ref?.url ?? null,
      linkedinSlug: ref?.slug ?? null,
      pastedProfileText: profileText || null,
      cvText,
      cvPageCount,
      locale: fields.locale,
      source: "career_self_serve",
      known: {
        name,
        // Typed by the person themselves, so it is confirmed. A name derived
        // from a slug is not, and stays unconfirmed.
        nameConfirmed: Boolean(fields.name?.trim()),
        targetRole: fields.targetRole?.trim() || null,
      },
    });

    if (!result.ok || !result.preview) {
      return fail(
        "NOT_ENOUGH_DETAIL",
        result.fallback?.detail ??
          "There wasn't enough detail to build a preview. Try pasting more of your profile.",
        422,
      );
    }

    // A self-serve preview held for review still belongs to the person who
    // asked for it, and the reason it was held is always about how much
    // material they gave us. Ask for more rather than showing a blank page.
    if (result.preview.status !== "ready") {
      return fail(
        "NEEDS_MORE_DETAIL",
        "We could read some of it, but not enough to say anything useful. Adding your full experience section usually fixes it.",
        422,
      );
    }

    return NextResponse.json(
      { token: result.preview.token, url: result.previewUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[career] self-serve request failed", error);
    return fail(
      "GENERATION_FAILED",
      "Something went wrong building your preview. Please try again.",
      500,
    );
  }
}

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? value : undefined;
}
