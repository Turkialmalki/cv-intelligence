"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import type { ActionResult } from "@/app/admin/actions";

import { ActionMessage, Field, TextArea } from "./primitives";

/**
 * Adding a lead.
 *
 * The whole form is optional except name and email, because the LinkedIn
 * conversation that produces these leads rarely supplies everything at once.
 * The CV is uploaded on the lead's own page immediately afterwards, which
 * keeps this step to a few seconds.
 */
export function NewLeadForm({
  onCreate,
}: {
  onCreate: (formData: FormData) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionResult | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    setPending(true);
    setState(null);

    const formData = new FormData(event.currentTarget);
    try {
      const result = await onCreate(formData);
      setState(result);
      if (result.ok && result.id) {
        router.push(`/admin/leads/${result.id}`);
        return;
      }
    } catch {
      setState({ ok: false, message: "Something went wrong." });
    }
    setPending(false);
  };

  return (
    <div className="min-h-dvh bg-ink-50/40">
      <header className="border-b border-ink-200 bg-white">
        <div className="container-page flex h-16 items-center gap-3">
          <Link
            href="/admin"
            className="btn-ghost !min-h-[36px] !px-2.5 !text-[13px]"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            Pipeline
          </Link>
          <div className="text-[15px] font-bold text-ink-900">Add lead</div>
        </div>
      </header>

      <main className="container-page py-8">
        <form onSubmit={submit} className="card max-w-2xl space-y-4 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" name="name" required placeholder="Ahmed Al-Qahtani" />
            <Field
              label="Email"
              name="email"
              type="email"
              required
              placeholder="name@example.com"
            />
          </div>

          <Field
            label="LinkedIn URL"
            name="linkedinUrl"
            type="url"
            placeholder="https://www.linkedin.com/in/…"
            hint="Optional. Useful when the same person messages again later."
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Target role"
              name="targetRole"
              placeholder="Senior Project Manager"
              hint="Drives the whole analysis. Worth asking for."
            />
            <Field
              label="Target company"
              name="targetCompany"
              placeholder="Optional"
            />
          </div>

          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">
              Report language
            </span>
            <select
              name="localePref"
              defaultValue="en"
              className="field mt-1.5 !py-2.5 !text-[14px]"
            >
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
            <span className="mt-1 block text-[12px] text-ink-400">
              The report opens in this language for them.
            </span>
          </label>

          <TextArea
            label="Internal notes"
            name="adminNotes"
            rows={3}
            placeholder="Where the conversation came from, what they asked for…"
            hint="Never shown to the candidate."
          />

          <div className="flex items-center gap-3 pt-1">
            <button type="submit" disabled={pending} className="btn-primary">
              {pending ? "Creating…" : "Create lead"}
            </button>
            <Link href="/admin" className="btn-ghost">
              Cancel
            </Link>
          </div>

          <ActionMessage state={state} />
        </form>
      </main>
    </div>
  );
}
