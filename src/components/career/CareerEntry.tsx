"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useLocale } from "@/lib/i18n/context";

/**
 * The public entry point.
 *
 * The headline does the whole job: most people arriving here believe their
 * CV is fine and the market is the problem. Telling them the presentation
 * might be the problem is both true and the reason to keep reading.
 *
 * On the input itself — the page asks for the profile text or a CV and does
 * not explain why a URL alone is not enough. That is not evasion, it is
 * editing: the reason is a paragraph about LinkedIn's API terms, and nobody
 * arriving to check their own career wants to read it. The LinkedIn URL field
 * is still offered, because people expect to give it and it is genuinely
 * useful as an identifier.
 */

const copy = {
  en: {
    headlineTop: "Your experience might not be the problem.",
    headlineBottom: "How it's presented might be.",
    sub: "Get a private preview showing what your profile says about you — and what it could say instead. Free, and takes about a minute.",
    cta: "See my career preview",
    ctaPending: "Building your preview…",

    profileLabel: "Your profile",
    profilePlaceholder:
      "Open your LinkedIn profile, select all, copy, and paste it here. Or paste your CV text.",
    profileHint: "The more you paste, the more specific the preview.",

    orUpload: "or upload your CV",
    fileChosen: (name: string) => `Attached: ${name}`,

    linkedinLabel: "LinkedIn URL",
    linkedinPlaceholder: "linkedin.com/in/you (optional)",
    nameLabel: "Your name",
    namePlaceholder: "Optional",
    roleLabel: "Role you're targeting",
    rolePlaceholder: "Optional",

    privacy:
      "Your preview is private and unlisted. Nothing is published, and nothing is shared.",
  },
  ar: {
    headlineTop: "قد لا تكون خبرتك هي المشكلة.",
    headlineBottom: "بل الطريقة التي تُعرض بها.",
    sub: "احصل على معاينة خاصة توضّح ما يقوله ملفك عنك — وما يمكن أن يقوله بدلاً من ذلك. مجاناً، وتستغرق دقيقة تقريباً.",
    cta: "أرني معاينتي المهنية",
    ctaPending: "جارٍ إعداد المعاينة…",

    profileLabel: "ملفك المهني",
    profilePlaceholder:
      "افتح ملفك على لينكدإن، حدّد الكل، انسخ، والصقه هنا. أو الصق نص سيرتك الذاتية.",
    profileHint: "كلما زاد ما تلصقه، كانت المعاينة أدق.",

    orUpload: "أو ارفع سيرتك الذاتية",
    fileChosen: (name: string) => `مرفق: ${name}`,

    linkedinLabel: "رابط لينكدإن",
    linkedinPlaceholder: "linkedin.com/in/you (اختياري)",
    nameLabel: "اسمك",
    namePlaceholder: "اختياري",
    roleLabel: "الدور الذي تستهدفه",
    rolePlaceholder: "اختياري",

    privacy: "معاينتك خاصة وغير مُدرجة. لا شيء يُنشر، ولا شيء يُشارك.",
  },
} as const;

export function CareerEntry() {
  const router = useRouter();
  const { locale, dir, setLocale } = useLocale();
  const t = copy[locale];
  const reduce = useReducedMotion();

  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    setPending(true);
    setError(null);

    const formData = new FormData(event.currentTarget);
    formData.set("locale", locale);

    try {
      const response = await fetch("/api/career/request", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as {
        token?: string;
        error?: { message?: string };
      };

      if (response.ok && payload.token) {
        router.push(`/career/${payload.token}`);
        return;
      }
      setError(payload.error?.message ?? "Something went wrong. Please try again.");
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  };

  const Wrapper = reduce ? "div" : motion.div;
  const animation = reduce
    ? {}
    : {
        initial: { opacity: 0, y: 16 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] as const },
      };

  return (
    <div className="min-h-dvh bg-white" dir={dir}>
      <div className="container-page flex justify-end pt-5">
        <button
          type="button"
          onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
          className="rounded-lg px-3 py-1.5 text-[13px] font-semibold text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
        >
          {locale === "ar" ? "English" : "العربية"}
        </button>
      </div>

      <main className="ambient-top">
        <div className="container-page pb-24 pt-10 sm:pt-16">
          <Wrapper {...animation}>
            <h1 className="max-w-3xl text-[32px] font-extrabold leading-[1.14] tracking-[-0.028em] text-ink-900 sm:text-[46px] lg:text-[54px]">
              {t.headlineTop}
              <br />
              <span className="text-ink-400">{t.headlineBottom}</span>
            </h1>

            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-500 sm:text-[19px]">
              {t.sub}
            </p>
          </Wrapper>

          <form onSubmit={submit} className="card mt-10 max-w-2xl p-5 sm:p-7">
            <label className="block">
              <span className="text-[13px] font-semibold text-ink-700">
                {t.profileLabel}
              </span>
              <textarea
                name="profileText"
                rows={7}
                placeholder={t.profilePlaceholder}
                className="field mt-1.5 !py-3 !text-[14px]"
              />
              <span className="mt-1 block text-[12px] text-ink-400">
                {t.profileHint}
              </span>
            </label>

            <div className="mt-4">
              <input
                ref={fileRef}
                type="file"
                name="cv"
                accept=".pdf,.docx,.txt"
                className="sr-only"
                onChange={(event) =>
                  setFileName(event.target.files?.[0]?.name ?? null)
                }
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn-ghost !min-h-[40px] !px-3 !text-[13px]"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {fileName ? t.fileChosen(fileName) : t.orUpload}
              </button>
            </div>

            <div className="mt-5 grid gap-4 border-t border-ink-200/70 pt-5 sm:grid-cols-2">
              <label className="block">
                <span className="text-[13px] font-semibold text-ink-700">
                  {t.nameLabel}
                </span>
                <input
                  name="name"
                  type="text"
                  placeholder={t.namePlaceholder}
                  className="field mt-1.5 !py-2.5 !text-[14px]"
                />
              </label>

              <label className="block">
                <span className="text-[13px] font-semibold text-ink-700">
                  {t.roleLabel}
                </span>
                <input
                  name="targetRole"
                  type="text"
                  placeholder={t.rolePlaceholder}
                  className="field mt-1.5 !py-2.5 !text-[14px]"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-[13px] font-semibold text-ink-700">
                  {t.linkedinLabel}
                </span>
                <input
                  name="linkedinUrl"
                  type="text"
                  placeholder={t.linkedinPlaceholder}
                  className="field mt-1.5 !py-2.5 !text-[14px]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={pending}
              className="btn-primary mt-6 w-full sm:w-auto"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {t.ctaPending}
                </>
              ) : (
                t.cta
              )}
            </button>

            {error && (
              <p
                role="status"
                className="mt-4 rounded-xl border border-signal-medium/40 bg-signal-medium/5 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-700"
              >
                {error}
              </p>
            )}

            <p className="mt-5 text-[12px] leading-relaxed text-ink-400">
              {t.privacy}
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
