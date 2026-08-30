import { renderEmail, type RenderedEmail } from "./shell";

/**
 * Lifecycle emails.
 *
 * The tone rule for everything in this file: these go to professionals about
 * their own career, from a person they have spoken to on LinkedIn. So no
 * urgency language, no fake scarcity, no "last chance", no exclamation marks,
 * and never more than a short paragraph before the link. A nudge that reads
 * as automated marketing costs more trust than the sale is worth.
 *
 * The Arabic is written as Arabic rather than translated, in the register a
 * Saudi professional would actually be written to.
 */

export const LIFECYCLE_TEMPLATES = [
  "report_reminder",
  "report_opened_no_purchase",
  "checkout_reminder",
  "payment_confirmation",
  "service_in_progress",
  "final_delivery",
  "linkedin_upsell",
  "portfolio_upsell",
  "delivery_followup",
] as const;

export type LifecycleTemplate = (typeof LIFECYCLE_TEMPLATES)[number];

export interface LifecycleInput {
  template: LifecycleTemplate;
  name: string;
  locale: "en" | "ar";
  /** The report URL. Present for everything except pure delivery notes. */
  url: string;
  /**
   * The candidate's single biggest finding, used to make the "you read it but
   * did not act" nudge specific rather than generic. Never invented — it is
   * the title of a finding the engine actually produced.
   */
  topFindingTitle?: string | null;
  /** Package name, for purchase and delivery emails. */
  packageName?: string | null;
}

const FOOTER = {
  en: "This link is private to you. If you would rather not receive further messages about your CV, reply to this email and I will stop.",
  ar: "هذا الرابط خاص بك. إذا كنت تفضّل عدم استلام رسائل أخرى بخصوص سيرتك الذاتية، رد على هذه الرسالة وسأتوقف.",
} as const;

const GREETING = {
  en: (name: string) => `Hi ${name},`,
  ar: (name: string) => `أهلاً ${name}،`,
} as const;

function copyFor(input: LifecycleInput): {
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string } | undefined;
} {
  const { locale, url, packageName } = input;
  const en = locale === "en";
  const finding = input.topFindingTitle?.trim() || null;
  const service = packageName?.trim() || null;

  switch (input.template) {
    case "report_reminder":
      return {
        subject: en
          ? "Your CV analysis is ready"
          : "تحليل سيرتك الذاتية جاهز",
        preheader: en
          ? "It is still here whenever you have a few minutes."
          : "التقرير موجود متى ما توفّر لديك وقت.",
        paragraphs: en
          ? [
              "I put together the analysis of your CV — it covers where it stands now, what is holding it back, and what it could realistically reach.",
              "It takes about five minutes to read.",
            ]
          : [
              "جهّزت تحليل سيرتك الذاتية — يغطّي وضعها الحالي، وما الذي يعيقها، وإلى أين يمكن أن تصل واقعياً.",
              "قراءته تأخذ خمس دقائق تقريباً.",
            ],
        cta: {
          label: en ? "Open my analysis" : "افتح التحليل",
          url,
        },
      };

    case "report_opened_no_purchase":
      return {
        subject: en
          ? "One thing worth fixing in your CV"
          : "نقطة واحدة تستحق التعديل في سيرتك",
        preheader: en
          ? "The single biggest opportunity from your analysis."
          : "أكبر فرصة تحسين ظهرت في تحليلك.",
        paragraphs: en
          ? [
              finding
                ? `Looking again at your analysis, the biggest single opportunity is this: ${finding.toLowerCase()}.`
                : "Looking again at your analysis, the biggest opportunity is in how your experience is positioned rather than in the experience itself.",
              "Your analysis is still available at the link below if you would like to go through it again, and I am happy to answer any question about it.",
            ]
          : [
              finding
                ? `بمراجعة تحليلك مرة أخرى، أكبر فرصة تحسين هي: ${finding}.`
                : "بمراجعة تحليلك مرة أخرى، أكبر فرصة هي في طريقة تموضع خبرتك، لا في الخبرة نفسها.",
              "التحليل ما زال متاحاً على الرابط أدناه إذا رغبت في مراجعته، ويسعدني الإجابة على أي سؤال بخصوصه.",
            ],
        cta: {
          label: en ? "Open my analysis" : "افتح التحليل",
          url,
        },
      };

    case "checkout_reminder":
      return {
        subject: en
          ? "You started a CV transformation"
          : "بدأت طلب إعادة بناء سيرتك",
        preheader: en
          ? "Picking up where you left off."
          : "استكمال ما بدأته.",
        paragraphs: en
          ? [
              "You started checking out but did not finish. Nothing has been charged.",
              "If something was unclear — the scope, the timeline, the price — reply here and I will answer directly.",
            ]
          : [
              "بدأت عملية الدفع ولم تكتمل. لم يتم خصم أي مبلغ.",
              "إذا كان هناك شيء غير واضح — النطاق أو المدة أو السعر — رد هنا وسأجيبك مباشرة.",
            ],
        cta: {
          label: en ? "Back to my analysis" : "العودة إلى التحليل",
          url,
        },
      };

    case "payment_confirmation":
      return {
        subject: en
          ? "Payment received — work starts now"
          : "تم استلام الدفعة — بدأ العمل",
        preheader: en
          ? "Confirmation of your order."
          : "تأكيد طلبك.",
        paragraphs: en
          ? [
              service
                ? `Your payment for ${service} has been received. Thank you.`
                : "Your payment has been received. Thank you.",
              "I will start on your CV and come back to you with the first version. If anything about your target role has changed since we spoke, reply and let me know now rather than later.",
            ]
          : [
              service
                ? `تم استلام الدفعة الخاصة بباقة ${service}. شكراً لك.`
                : "تم استلام الدفعة. شكراً لك.",
              "سأبدأ العمل على سيرتك وأعود إليك بالنسخة الأولى. وإذا تغيّر شيء بخصوص الدور المستهدف منذ آخر تواصل بيننا، أخبرني الآن وليس لاحقاً.",
            ],
        cta: { label: en ? "View my analysis" : "اعرض التحليل", url },
      };

    case "service_in_progress":
      return {
        subject: en ? "Your CV is being rewritten" : "جاري العمل على سيرتك",
        preheader: en ? "A quick status update." : "تحديث سريع عن حالة العمل.",
        paragraphs: en
          ? [
              "Work on your CV is underway. I am rebuilding it from your existing content — nothing gets added that you did not tell me.",
              "If you have any figures for the results in your CV that were not in the original document, now is the best time to send them.",
            ]
          : [
              "العمل على سيرتك جارٍ الآن. أعيد بناءها من محتواك الحالي — ولا يُضاف أي شيء لم تذكره أنت.",
              "إذا كان لديك أرقام تخص نتائج أعمالك ولم تكن موجودة في الملف الأصلي، هذا أفضل وقت لإرسالها.",
            ],
        cta: undefined,
      };

    case "final_delivery":
      return {
        subject: en ? "Your new CV is ready" : "سيرتك الجديدة جاهزة",
        preheader: en
          ? "Your rewritten CV is attached to your order."
          : "سيرتك بعد إعادة الكتابة جاهزة.",
        paragraphs: en
          ? [
              "Your rewritten CV is ready. Everything in it comes from your own experience — restructured, sharpened and formatted so screening software can read it cleanly.",
              "Read it once end to end. If anything does not sound like you, tell me and I will adjust it.",
            ]
          : [
              "سيرتك بعد إعادة الكتابة جاهزة. كل ما فيها مأخوذ من خبرتك أنت — أُعيد ترتيبه وصياغته وتنسيقه بحيث تقرأه أنظمة التوظيف بوضوح.",
              "اقرأها كاملة مرة واحدة. وإذا كان فيها ما لا يشبه أسلوبك، أخبرني وسأعدّله.",
            ],
        cta: { label: en ? "Open my report" : "افتح التقرير", url },
      };

    case "delivery_followup":
      return {
        subject: en ? "How is the new CV performing?" : "كيف أداء السيرة الجديدة؟",
        preheader: en
          ? "A short check-in."
          : "متابعة قصيرة.",
        paragraphs: en
          ? [
              "It has been a couple of weeks since your new CV was delivered. How is it going — any responses yet?",
              "If you want a small adjustment for a specific role you are applying to, send me the posting and I will look at it.",
            ]
          : [
              "مرّ أسبوعان تقريباً على تسليم سيرتك الجديدة. كيف الأمور — هل وصلتك ردود؟",
              "إذا احتجت تعديلاً بسيطاً لوظيفة معيّنة تتقدّم لها، أرسل لي الإعلان وسأطّلع عليه.",
            ],
        cta: undefined,
      };

    case "linkedin_upsell":
      return {
        subject: en
          ? "Your LinkedIn is doing a different job to your CV"
          : "ملفك في لينكدإن يؤدي دوراً مختلفاً عن سيرتك",
        preheader: en
          ? "The other half of how you are found."
          : "النصف الآخر من طريقة وصول الفرص إليك.",
        paragraphs: en
          ? [
              "Your CV is now saying the right things. LinkedIn is where recruiters find you before they ever ask for a CV, and it is usually still written in the old wording.",
              "The same positioning applied to your headline, About section and experience takes about a week.",
            ]
          : [
              "سيرتك الآن توصل الرسالة الصحيحة. ولينكدإن هو المكان الذي يجدك فيه الموظِّفون قبل أن يطلبوا السيرة أصلاً، وغالباً يكون ما زال مكتوباً بالصياغة القديمة.",
              "تطبيق نفس التموضع على العنوان المهني وقسم «نبذة عني» والخبرات يستغرق أسبوعاً تقريباً.",
            ],
        cta: { label: en ? "See the options" : "اعرض الخيارات", url },
      };

    case "portfolio_upsell":
      return {
        subject: en
          ? "A profile page to send instead of an attachment"
          : "صفحة ملف مهني ترسلها بدل المرفقات",
        preheader: en
          ? "One link that carries your whole profile."
          : "رابط واحد يحمل ملفك المهني كاملاً.",
        paragraphs: en
          ? [
              "With your CV and LinkedIn aligned, the last piece is a single page you can send: your experience, selected work and how to reach you, at one link.",
              "It is the easiest thing to put in a message when someone asks what you do.",
            ]
          : [
              "بعد أن أصبحت سيرتك ولينكدإن متناسقين، تبقّى عنصر واحد: صفحة واحدة ترسلها — خبرتك وأبرز أعمالك وطريقة التواصل معك، في رابط واحد.",
              "وهي أسهل شيء ترسله في رسالة حين يسألك أحدهم عن عملك.",
            ],
        cta: { label: en ? "See the options" : "اعرض الخيارات", url },
      };
  }
}

export function buildLifecycleEmail(input: LifecycleInput): RenderedEmail {
  const copy = copyFor(input);
  const name = input.name.trim() || (input.locale === "ar" ? "صديقي" : "there");

  return renderEmail({
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    greeting: GREETING[input.locale](name),
    paragraphs: copy.paragraphs,
    cta: copy.cta,
    footerNote: FOOTER[input.locale],
  });
}
