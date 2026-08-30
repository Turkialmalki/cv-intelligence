import { renderEmail, type RenderedEmail } from "../email/shell";

import type { CareerPresenceAnalysis } from "./analysis";
import type { CareerProfile } from "./profile";
import { themeLabel } from "./themes";

/**
 * The email that carries a preview to the person it is about.
 *
 * This is the hardest piece of copy in the product, because of who receives
 * it: a working professional who did not ask for anything, opening a message
 * from a stranger that says it has rebuilt their CV. It has about two seconds
 * to not read as spam, and one wrong sentence makes it read as an insult.
 *
 * Three rules follow from that.
 *
 * **It says something only their own profile could support.** A cold email
 * that opens "I came across your profile" is indistinguishable from a hundred
 * others; one that names their actual field and their actual years of
 * experience is evidently not a blast. That specificity is the whole argument
 * for the message, so when the profile does not support it the clause is
 * dropped rather than filled with something generic — exactly the rule the CV
 * rewrite is held to.
 *
 * **It does not lead with the diagnosis.** The analysis knows what is weakest
 * about their positioning, and putting that in a cold email is telling someone
 * their CV is bad before they have any reason to trust the sender. The gap is
 * what the *page* is for. The email's only job is to earn the click.
 *
 * **It carries no CV content.** Not a rewritten line, not a score, not a
 * finding. Email is forwarded, quoted and archived in places we do not
 * control, and everything of substance stays behind the preview link — which
 * is a credential, and which the person can be sent again if they lose it.
 *
 * The closing line offering to be ignored is deliberate and not
 * self-deprecation: an unsubscribe promise that costs the reader nothing is
 * the cheapest way to make a first contact feel like a person rather than a
 * sequence.
 */

export interface PreviewEmailInput {
  /** What to call them. Never an unconfirmed, slug-derived name. */
  firstName: string | null;
  profile: CareerProfile;
  analysis: CareerPresenceAnalysis;
  previewUrl: string;
  locale: "en" | "ar";
  /** The sender's own first name, when configured. */
  senderName?: string | null;
}

/**
 * The one specific, checkable thing the email says about them.
 *
 * Returns null when the profile supports nothing specific — a profile with no
 * dated roles and no evidenced domain. The caller then sends the shorter
 * version rather than a padded one.
 */
function groundedDescription(
  profile: CareerProfile,
  locale: "en" | "ar",
): string | null {
  const years = profile.inferred.yearsExperience;
  const domain = profile.inferred.careerThemes[0] ?? null;

  const roundedYears =
    years !== null && years >= 2 ? Math.round(years) : null;

  if (locale === "ar") {
    const domainAr = domain ? themeLabel(domain, "ar") : null;
    if (roundedYears && domainAr) {
      return `${roundedYears} سنوات في ${domainAr}`;
    }
    if (domainAr) return `عملك في ${domainAr}`;
    if (roundedYears) return `${roundedYears} سنوات من الخبرة`;
    return null;
  }

  if (roundedYears && domain) {
    return `${roundedYears} years in ${domain.toLowerCase()}`;
  }
  if (domain) return `your work in ${domain.toLowerCase()}`;
  if (roundedYears) return `${roundedYears} years of experience`;
  return null;
}

export function buildPreviewEmail(input: PreviewEmailInput): RenderedEmail {
  const { locale, previewUrl } = input;
  const isArabic = locale === "ar";
  const name = input.firstName?.trim() || null;
  const described = groundedDescription(input.profile, locale);
  const sender = input.senderName?.trim() || null;

  if (isArabic) {
    const paragraphs = [
      described
        ? `شاهدت ملفك المهني — ${described} — وأعددت لك صفحة تعرض سيرتك الذاتية بعد إعادة بنائها.`
        : "شاهدت ملفك المهني وأعددت لك صفحة تعرض سيرتك الذاتية بعد إعادة بنائها.",
      "هي سجلك أنت، مُعاد صياغته ليُقرأ كما ينبغي. كل الأدوار، وليست عيّنة.",
      "لا يوجد ما تملؤه، ولا حساب تنشئه. اضغط وشاهد.",
    ];
    if (sender) paragraphs.push(`— ${sender}`);

    return renderEmail({
      locale,
      subject: name ? `${name}، أعدت بناء سيرتك الذاتية` : "أعدت بناء سيرتك الذاتية",
      preheader: "صفحة أعددتها لك. لا يوجد ما تملؤه.",
      greeting: name ? `${name}،` : "مرحباً،",
      paragraphs,
      cta: { label: "شاهد سيرتك", url: previewUrl },
      footerNote:
        "إن لم يكن هذا مناسباً، تجاهل الرسالة ولن أتابع معك مرة أخرى.",
    });
  }

  const paragraphs = [
    described
      ? `I came across your profile — ${described} — and put together a page showing what your CV looks like rebuilt.`
      : "I came across your profile and put together a page showing what your CV looks like rebuilt.",
    "It is your own history, rewritten to read the way it should. Every role, not a sample.",
    "Nothing to fill in and no account to create. Just open it.",
  ];
  if (sender) paragraphs.push(`— ${sender}`);

  return renderEmail({
    locale,
    subject: name ? `${name}, I rebuilt your CV` : "I rebuilt your CV",
    preheader: "A page I made for you. Nothing to fill in.",
    greeting: name ? `${name},` : "Hello,",
    paragraphs,
    cta: { label: "See your CV", url: previewUrl },
    footerNote:
      "If this isn't of interest, ignore it and I won't follow up again.",
  });
}
