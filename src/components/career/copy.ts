import type { Locale } from "@/lib/i18n/dictionary";

/**
 * Copy for the career preview.
 *
 * Kept local to this experience rather than merged into the shared
 * dictionary. The preview is one page with its own voice — it speaks to a
 * stranger who did not ask for it, so it is quieter and more careful than the
 * marketing site — and folding it into the global dictionary would invite the
 * two to drift into each other.
 *
 * The Arabic is written as Arabic. A prospect in Riyadh reading a literal
 * translation of English sentence order knows immediately that no one wrote
 * this for them.
 */

export const careerCopy = {
  en: {
    eyebrow: "A private career preview",
    heroWithName: (name: string) =>
      `${name}, your experience may be stronger than the way it's currently positioned.`,
    heroWithoutName:
      "Your experience may be stronger than the way it's currently positioned.",
    heroSub:
      "I found several opportunities to make your professional story clearer, stronger and easier for a recruiter to understand.",

    presenceTitle: "Career presence",
    presenceOutOf: "out of 100",
    strengthLabel: "Career strength",
    presentationLabel: "How well it comes across",
    gapLabel: "The gap",
    gapExplainer:
      "The difference between what your experience is and how clearly it lands. That gap is the part worth fixing.",

    advantageTitle: "Your strongest advantage",
    opportunityTitle: "Your biggest opportunity",

    positioningTitle: "Positioning",
    positioningCurrent: "Current",
    positioningRecommended: "Recommended",
    positioningEmpty: "You don't currently have a headline.",

    transformationTitle: "Experience transformation",
    transformationBefore: "Your current wording",
    transformationAfter: "A stronger version",
    transformationNote: "What changed",
    transformationOpportunity: "What would make it stronger still",
    transformationMore: (count: number) =>
      `${count} more experience ${count === 1 ? "improvement" : "improvements"} identified`,

    additionalTitle: "Additional opportunities",
    additionalLocked: "Full recommendations included with the transformation",

    offerTitle: "What I'd actually recommend",
    offerWhy: "Why this one",
    offerCta: "Continue",
    offerNoneTitle: "Honestly — you don't need much from me",
    priceOnRequest: "Price on request",

    /* ---- Bento ---- */
    bentoProfileYears: "years of experience",
    bentoScoreIncompleteTitle: "Assessment incomplete",
    bentoScoreIncompleteBody:
      "There isn't enough on your profile yet to score it fairly. That is a gap in the profile, not in your career.",
    bentoGapSuffix: "available to close",
    bentoStrengthsLabel: "What you already have",
    bentoOpportunityLabel: "Your biggest opportunity",
    bentoStoryLabel: "Your career so far",
    bentoStoryDestination: "Where this points",
    bentoBeforeAfterLabel: "Your own words, rewritten",
    bentoCvLabel: "Your CV",
    bentoCvTitle: "Rebuilt, page one",
    bentoLinkedinLabel: "Your LinkedIn",
    bentoLinkedinTitle: "Repositioned",
    bentoPortfolioLabel: "Your personal page",
    bentoPortfolioTitle: "A page you can send",
    bentoOpen: "View",
    bentoClose: "Close",
    bentoOfferLabel: "What I recommend for you",

    /* ---- Rebuilt experience ---- */
    heroCta: "See what your profile could become",
    heroScoreLabel: "Career presence",
    heroGapLabel: "The gap to close",
    heroStrengthsLabel: "Strengths found",
    heroOpportunitiesLabel: "Opportunities",

    snapshotTitle: "Your career at a glance",
    snapshotYears: "Years of experience",
    snapshotAreas: "Career areas",
    snapshotRoles: "Roles held",

    observationsTitle: "There is value in your record that isn't visible yet.",
    observationStrength: "What you already have",
    observationProblem: "What is working against you",
    observationOpportunity: "What it would be worth",

    cvTitle: "Your CV, rebuilt",
    cvLead:
      "Built from your own roles and your own wording — the first page, as it would be delivered.",
    cvCta: "Rebuild my CV",

    linkedinTitle: "Your LinkedIn, repositioned",
    linkedinLead:
      "The same experience, written so the first six seconds of a reader's attention land somewhere useful.",

    portfolioTitle: "Your personal page",
    portfolioLead:
      "A single page you can send instead of a CV. Generated from your own record — no sample content.",

    mapTitle: "How your career actually reads",
    mapLead:
      "The line your roles already draw, and where it points next.",

    opportunityMapTitle: "What I would fix, in order",
    opportunityMapLocked: "Included in the full rebuild",

    revealTitleA: "This is not an experience problem.",
    revealTitleB: "It is a presentation problem.",
    revealBody:
      "You have the record. My work is turning it into something a reader understands in seconds instead of minutes.",

    offerLead: "What I would recommend for you",
    offerSecondaryTitle: "Want the full professional presence?",
    offerSecondaryBody: "CV, LinkedIn and personal page, built together.",

    trustPrivate: "Private link — not indexed, not public",
    trustEvidence: "Every claim traced to your own profile",
    trustNoInvention: "No invented achievements, ever",
    trustSecure: "Secure payment",

    noteTitle: "A note from me",
    noteSignature: "Turki Almalki",

    evidenceNote:
      "Everything above comes from your own profile. Nothing here was invented.",
    footerNote: "This page is private and was prepared for you alone.",
    /* ---- Showroom ---- */
    srPrivate: "Private career preview",
    srPractice: "Career Intelligence",
    srDomainsLabel: "Your career, in its own words",
    srMetricYears: "Years of experience",
    srMetricDomains: "Career domains",
    srMetricRoles: "Roles on record",
    srMetricSkills: "Verified skills",
    srGapLocked: "Full recommendations included",
    srStoryLabel: "Your career so far",

    srStatePreview: "Preview",
    srStateLocked: "Locked",
    srStatePurchased: "Purchased",
    srStateInProgress: "In progress",
    srStateDelivered: "Delivered",

    srQualityClarity: "Clarity",
    srQualitySearch: "Searchability",
    srQualityPositioning: "Positioning",

    srCvUnlockLabel: "Start here",
    srCvUnlockTitle: "Unlock your full CV",
    srCvLockedSummary: "Professional summary",
    srCvLockedExperience: "Rewritten experience",
    srCvLockedRecommendations: "Recommendations",
    srCvPurchasedTitle: "Your CV is underway",
    srCvPurchasedBody:
      "I'm rebuilding it from your own record by hand — there's no file to download yet, and I won't pretend otherwise. The finished CV goes to the email address you used at checkout, as an editable document and a PDF. Reply to that email any time if your target role has changed.",
    srUnlockCta: "Unlock my full CV",

    srServicesLabel: "Everything I can build for you",
    srServiceOwned: "Yours",
    srClosingEyebrow: "The complete picture",
    srClosingTitle: "Your professional presence, built as one thing",
    srClosingBody:
      "Different platforms, one professional story. Built together so a recruiter meets the same person everywhere they look.",
    srClosingCta: "Build my complete presence",

    srStickyPrefix: "Full CV",
    srOpen: "Open",

    temporaryTitle: "This page didn't load",
    temporaryBody:
      "Something went wrong on our side — your link is fine. Refresh in a moment, and if it keeps happening reply to my message.",
    unavailableTitle: "This preview is no longer available",
    unavailableBody:
      "The link has expired or been withdrawn. If you were sent it recently, reply to the message and I'll send a fresh one.",
  },

  ar: {
    eyebrow: "معاينة مهنية خاصة",
    heroWithName: (name: string) =>
      `${name}، خبرتك قد تكون أقوى من الطريقة التي تُعرض بها حالياً.`,
    heroWithoutName: "خبرتك قد تكون أقوى من الطريقة التي تُعرض بها حالياً.",
    heroSub:
      "وجدت عدة فرص تجعل قصتك المهنية أوضح وأقوى وأسهل على مسؤول التوظيف أن يفهمها.",

    presenceTitle: "الحضور المهني",
    presenceOutOf: "من 100",
    strengthLabel: "قوة المسيرة",
    presentationLabel: "وضوح إيصالها",
    gapLabel: "الفجوة",
    gapExplainer:
      "الفرق بين ما هي عليه خبرتك فعلاً وبين وضوح وصولها. هذه الفجوة هي ما يستحق العمل عليه.",

    advantageTitle: "أقوى ما لديك",
    opportunityTitle: "أكبر فرصة أمامك",

    positioningTitle: "التموضع المهني",
    positioningCurrent: "الحالي",
    positioningRecommended: "المقترح",
    positioningEmpty: "لا يوجد لديك عنوان مهني حالياً.",

    transformationTitle: "تحويل عرض الخبرة",
    transformationBefore: "صياغتك الحالية",
    transformationAfter: "صياغة أقوى",
    transformationNote: "ما الذي تغيّر",
    transformationOpportunity: "ما الذي سيجعلها أقوى",
    transformationMore: (count: number) => `و${count} تحسيناً إضافياً في الخبرات`,

    additionalTitle: "فرص إضافية",
    additionalLocked: "التوصيات الكاملة تأتي مع خدمة التحويل",

    offerTitle: "ما أنصحك به فعلاً",
    offerWhy: "لماذا هذا تحديداً",
    offerCta: "المتابعة",
    offerNoneTitle: "بصراحة — لا تحتاج الكثير مني",
    priceOnRequest: "السعر عند الطلب",

    /* ---- بنتو ---- */
    bentoProfileYears: "سنوات خبرة",
    bentoScoreIncompleteTitle: "التقييم غير مكتمل",
    bentoScoreIncompleteBody:
      "لا يوجد في ملفك ما يكفي لتقييمه بإنصاف بعد. هذا نقص في الملف، لا في مسيرتك.",
    bentoGapSuffix: "قابلة للإغلاق",
    bentoStrengthsLabel: "ما تملكينه بالفعل",
    bentoOpportunityLabel: "أكبر فرصة أمامك",
    bentoStoryLabel: "مسيرتك حتى الآن",
    bentoStoryDestination: "إلى أين يشير هذا",
    bentoBeforeAfterLabel: "كلماتك أنت، بصياغة أقوى",
    bentoCvLabel: "سيرتك الذاتية",
    bentoCvTitle: "معاد بناؤها — الصفحة الأولى",
    bentoLinkedinLabel: "لينكدإن",
    bentoLinkedinTitle: "بتموضع مختلف",
    bentoPortfolioLabel: "صفحتك الشخصية",
    bentoPortfolioTitle: "صفحة ترسلينها",
    bentoOpen: "عرض",
    bentoClose: "إغلاق",
    bentoOfferLabel: "ما أنصحك به",

    /* ---- التجربة المعاد بناؤها ---- */
    heroCta: "شاهد كيف يمكن أن يصبح ملفك",
    heroScoreLabel: "الحضور المهني",
    heroGapLabel: "الفجوة القابلة للإغلاق",
    heroStrengthsLabel: "نقاط قوة",
    heroOpportunitiesLabel: "فرص",

    snapshotTitle: "مسيرتك في لمحة",
    snapshotYears: "سنوات الخبرة",
    snapshotAreas: "مجالات مهنية",
    snapshotRoles: "أدوار شغلتها",

    observationsTitle: "في سجلك المهني قيمة لا تظهر بوضوح حتى الآن.",
    observationStrength: "ما تملكه بالفعل",
    observationProblem: "ما يعمل ضدك",
    observationOpportunity: "ما الذي يستحقه ذلك",

    cvTitle: "سيرتك الذاتية، معاد بناؤها",
    cvLead:
      "مبنية من أدوارك أنت وصياغتك أنت — الصفحة الأولى كما ستُسلَّم.",
    cvCta: "أعد بناء سيرتي",

    linkedinTitle: "لينكدإن، بتموضع مختلف",
    linkedinLead:
      "الخبرة نفسها، مكتوبة بحيث تقع أول ست ثوانٍ من انتباه القارئ في مكان مفيد.",

    portfolioTitle: "صفحتك الشخصية",
    portfolioLead:
      "صفحة واحدة ترسلها بدل السيرة الذاتية. مولّدة من سجلك أنت — بلا محتوى تجريبي.",

    mapTitle: "كيف تُقرأ مسيرتك فعلاً",
    mapLead: "الخط الذي ترسمه أدوارك بالفعل، وإلى أين يشير.",

    opportunityMapTitle: "ما سأصلحه، بالترتيب",
    opportunityMapLocked: "مشمول في إعادة البناء الكاملة",

    revealTitleA: "هذه ليست مشكلة خبرة.",
    revealTitleB: "إنها مشكلة في طريقة العرض.",
    revealBody:
      "السجل موجود لديك. عملي هو تحويله إلى شيء يفهمه القارئ في ثوانٍ بدل دقائق.",

    offerLead: "ما أنصحك به",
    offerSecondaryTitle: "تريد الحضور المهني كاملاً؟",
    offerSecondaryBody: "السيرة الذاتية، لينكدإن، والصفحة الشخصية — تُبنى معاً.",

    trustPrivate: "رابط خاص — غير مفهرس وغير عام",
    trustEvidence: "كل عبارة مرتبطة بملفك أنت",
    trustNoInvention: "لا إنجازات مُختلقة، أبداً",
    trustSecure: "دفع آمن",

    noteTitle: "ملاحظة مني",
    noteSignature: "تركي المالكي",

    evidenceNote: "كل ما سبق مأخوذ من ملفك أنت. لا شيء هنا مُختلق.",
    footerNote: "هذه الصفحة خاصة وأُعدّت لك وحدك.",
    /* ---- المعرض ---- */
    srPrivate: "معاينة مهنية خاصة",
    srPractice: "استشارات مهنية",
    srDomainsLabel: "مسيرتك، بكلماتها هي",
    srMetricYears: "سنوات الخبرة",
    srMetricDomains: "مجالات مهنية",
    srMetricRoles: "أدوار موثّقة",
    srMetricSkills: "مهارات مؤكدة",
    srGapLocked: "التوصيات الكاملة مشمولة",
    srStoryLabel: "مسيرتك حتى الآن",

    srStatePreview: "معاينة",
    srStateLocked: "مقفل",
    srStatePurchased: "تم الشراء",
    srStateInProgress: "قيد التنفيذ",
    srStateDelivered: "تم التسليم",

    srQualityClarity: "الوضوح",
    srQualitySearch: "الظهور في البحث",
    srQualityPositioning: "التموضع",

    srCvUnlockLabel: "ابدأ من هنا",
    srCvUnlockTitle: "افتح سيرتك الذاتية كاملة",
    srCvLockedSummary: "الملخص المهني",
    srCvLockedExperience: "الخبرة بصياغة جديدة",
    srCvLockedRecommendations: "التوصيات",
    srCvPurchasedTitle: "سيرتك الذاتية قيد الإعداد",
    srCvPurchasedBody:
      "أعيد بناءها الآن من سجلك أنت، يدوياً — لا يوجد ملف جاهز للتحميل بعد، ولن أدّعي غير ذلك. ستصلك السيرة النهائية على البريد الذي استخدمته عند الدفع، كملف قابل للتعديل ونسخة PDF. ردّ على تلك الرسالة في أي وقت إن تغيّر الدور المستهدف.",
    srUnlockCta: "افتح سيرتي كاملة",

    srServicesLabel: "كل ما يمكنني بناؤه لك",
    srServiceOwned: "لك",
    srClosingEyebrow: "الصورة الكاملة",
    srClosingTitle: "حضورك المهني، مبنيّ كوحدة واحدة",
    srClosingBody:
      "منصات مختلفة، وقصة مهنية واحدة. تُبنى معاً حتى يقابل مسؤول التوظيف الشخص نفسه أينما نظر.",
    srClosingCta: "ابنِ حضوري الكامل",

    srStickyPrefix: "السيرة كاملة",
    srOpen: "افتح",

    temporaryTitle: "لم تُحمَّل الصفحة",
    temporaryBody:
      "حدث خطأ من جهتنا — رابطك سليم. حدّث الصفحة بعد لحظات، وإن تكرر الأمر ردّ على رسالتي.",
    unavailableTitle: "هذه المعاينة لم تعد متاحة",
    unavailableBody:
      "انتهت صلاحية الرابط أو تم سحبه. إن كنت قد استلمته مؤخراً، ردّ على الرسالة وسأرسل لك رابطاً جديداً.",
  },
} as const;

export type CareerCopy = (typeof careerCopy)[Locale];

export function copyFor(locale: Locale): CareerCopy {
  return careerCopy[locale];
}
